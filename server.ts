import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { Server as SocketIOServer } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import { repo } from './server/repository.ts';
import { registerRoutes } from './server/routes.ts';
import { verifyAdminToken } from './server/security.ts';
import { OnlineStatus } from './server/types.ts';

async function bootstrap() {
  await repo.init();

  const app = express();
  app.set('trust proxy', 1);

  // Security headers compatible with iframe preview and Google Maps JS SDK
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again later.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 1 * 60 * 1000,
    max: 400,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded. Slow down requests.' },
  });

  app.use('/api/auth', authLimiter);
  app.use('/api', apiLimiter);

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        callback(null, true);
      },
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
  });

  io.on('connection', (socket) => {
    const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
    const partnerId = typeof socket.handshake.auth?.partnerId === 'string' ? socket.handshake.auth.partnerId : '';

    if (token) {
      const admin = verifyAdminToken(token);
      if (admin) {
        socket.join('admins');
        socket.data.admin = admin;
        socket.emit('admin:connected', { adminId: admin.adminId, role: admin.role });
      }
    }

    if (partnerId) {
      socket.join(`partner:${partnerId}`);
      socket.data.partnerId = partnerId;
    }

    // Real-time Partner App GPS update via WebSocket (enforces consent + online policy)
    socket.on(
      'partner:location:update',
      async (payload: { partnerId?: string; lat: number; lng: number; accuracyMeters?: number; bookingId?: string }) => {
        const pid = payload?.partnerId || socket.data.partnerId;
        if (!pid || typeof payload?.lat !== 'number' || typeof payload?.lng !== 'number') return;
        const partner = await repo.findPartnerById(pid);
        if (!partner || partner.onlineStatus === OnlineStatus.OFFLINE || !partner.locationSharingConsent) {
          socket.emit('partner:location:rejected', {
            reason: 'Location sharing requires active online status and explicit partner consent.',
          });
          return;
        }
        const now = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        const point = {
          lat: payload.lat,
          lng: payload.lng,
          accuracyMeters: payload.accuracyMeters,
          updatedAt: now,
        };
        await repo.updatePartner(pid, { locationSharingActive: true, currentLocation: point });
        await repo.addLocationLog({
          logId: `LOC-${Date.now().toString(36).toUpperCase()}`,
          partnerId: pid,
          bookingId: payload.bookingId,
          lat: point.lat,
          lng: point.lng,
          accuracyMeters: point.accuracyMeters,
          purpose: payload.bookingId ? 'ACTIVE_BOOKING' : 'AVAILABILITY_DISPATCH',
          recordedAt: now,
          expiresAt,
        });
        io.to('admins').emit('partner:location', {
          partnerId: pid,
          onlineStatus: partner.onlineStatus,
          locationSharingActive: true,
          currentLocation: point,
        });
      }
    );
  });

  registerRoutes(app, io);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[HOMEHELP Admin Server] Listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('[HOMEHELP Admin Server] Fatal startup error:', err);
  process.exit(1);
});
