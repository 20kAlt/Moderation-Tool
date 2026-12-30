import axios from 'axios';
import crypto from 'crypto';
import express from 'express';
import { fileURLToPath } from 'url';
import { getGuildConfig, setGuildConfig } from './config/guildConfig.js';
import { logger } from '../utils/logger.js';

const dashboardDir = fileURLToPath(new URL('../dashboard/', import.meta.url));
const oauthStates = new Map();
const sessions = new Map();
const MANAGE_GUILD = 0x20n;
const ADMINISTRATOR = 0x8n;

function baseUrl() {
  return (process.env.DASHBOARD_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: baseUrl().startsWith('https://'),
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  };
}

function sessionFrom(req) {
  const id = req.headers.cookie
    ?.split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith('dashboard_session='))
    ?.split('=')[1];
  return id ? sessions.get(id) : null;
}

function canManageGuild(guild) {
  if (guild.owner) return true;
  try {
    const permissions = BigInt(guild.permissions ?? '0');
    return (permissions & (MANAGE_GUILD | ADMINISTRATOR)) !== 0n;
  } catch {
    return false;
  }
}

function requireSession(req, res) {
  const session = sessionFrom(req);
  if (!session) {
    res.status(401).json({ error: 'Login required' });
    return null;
  }
  return session;
}

function requireGuild(req, res, session, client) {
  const guildId = req.params.guildId;
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    res.status(404).json({ error: 'Bot is not in this server' });
    return null;
  }
  const guildInfo = session.guilds.find((entry) => entry.id === guildId);
  if (!guildInfo || !canManageGuild(guildInfo)) {
    res.status(403).json({ error: 'Manage Server permission required' });
    return null;
  }
  return guild;
}

export function setupDashboardRoutes(app, client) {
  app.use(express.json({ limit: '2mb' }));
  app.use('/dashboard', express.static(dashboardDir));

  app.get('/dashboard/login', (req, res) => {
    const clientId = process.env.CLIENT_ID;
    if (!clientId) {
      return res.status(500).send('CLIENT_ID is not configured.');
    }
    const state = crypto.randomBytes(24).toString('hex');
    oauthStates.set(state, Date.now());
    setTimeout(() => oauthStates.delete(state), 10 * 60 * 1000);
    const redirectUri = `${baseUrl()}/dashboard/oauth/callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'identify guilds',
      state,
      prompt: 'consent',
    });
    res.redirect(`https://discord.com/oauth2/authorize?${params}`);
  });

  app.get('/dashboard/oauth/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : null;
    const state = typeof req.query.state === 'string' ? req.query.state : null;
    if (!code || !state || !oauthStates.has(state)) {
      return res.status(400).send('Invalid OAuth state or code.');
    }
    oauthStates.delete(state);
    try {
      const redirectUri = `${baseUrl()}/dashboard/oauth/callback`;
      const tokenResponse = await axios.post(
        'https://discord.com/api/oauth2/token',
        new URLSearchParams({
          client_id: process.env.CLIENT_ID,
          client_secret: process.env.CLIENT_SECRET,
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
      const accessToken = tokenResponse.data.access_token;
      const headers = { Authorization: `Bearer ${accessToken}` };
      const [userResponse, guildResponse] = await Promise.all([
        axios.get('https://discord.com/api/users/@me', { headers }),
        axios.get('https://discord.com/api/users/@me/guilds', { headers }),
      ]);
      const guilds = guildResponse.data.filter((guild) =>
        canManageGuild(guild) && client.guilds.cache.has(guild.id));
      const sessionId = crypto.randomBytes(32).toString('hex');
      sessions.set(sessionId, {
        accessToken,
        user: userResponse.data,
        guilds,
        expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
      });
      res.cookie('dashboard_session', sessionId, cookieOptions());
      res.redirect('/dashboard/');
    } catch (error) {
      logger.error('Dashboard OAuth callback failed:', error);
      res.status(500).send('Dashboard login failed. Please try again.');
    }
  });

  app.get('/dashboard/api/me', (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    res.json({ user: session.user });
  });

  app.get('/dashboard/api/guilds', (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    res.json({
      guilds: session.guilds.map((guild) => ({
        id: guild.id,
        name: guild.name,
        icon: guild.icon,
        owner: guild.owner,
      })),
    });
  });

  app.get('/dashboard/api/config/:guildId', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    if (!requireGuild(req, res, session, client)) return;
    try {
      const config = await getGuildConfig(client, req.params.guildId);
      res.json({ config });
    } catch (error) {
      logger.error(`Dashboard config read failed for ${req.params.guildId}:`, error);
      res.status(500).json({ error: 'Failed to load configuration' });
    }
  });

  app.put('/dashboard/api/config/:guildId', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    if (!requireGuild(req, res, session, client)) return;
    if (!req.body?.config || typeof req.body.config !== 'object') {
      return res.status(400).json({ error: 'Configuration object required' });
    }
    try {
      await setGuildConfig(client, req.params.guildId, req.body.config);
      res.json({ success: true });
    } catch (error) {
      logger.error(`Dashboard config save failed for ${req.params.guildId}:`, error);
      res.status(500).json({ error: 'Failed to save configuration' });
    }
  });

  app.post('/dashboard/logout', (req, res) => {
    const id = req.headers.cookie
      ?.split(';')
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith('dashboard_session='))
      ?.split('=')[1];
    if (id) sessions.delete(id);
    res.clearCookie('dashboard_session', { path: '/' });
    res.json({ success: true });
  });
}
