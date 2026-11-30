process.env.NODE_ENV = 'test';
process.env.SESSION_PEPPER = 'test-pepper';
process.env.LIVEKIT_URL = 'ws://127.0.0.1:7880';
process.env.LIVEKIT_API_KEY = 'testkey';
process.env.LIVEKIT_API_SECRET = 'testsecret';
// Kurzer Intervall, damit der E2E-Test die harte Trennung ohne 10 s Wartezeit prüfen kann.
process.env.ENFORCEMENT_INTERVAL_MS = '150';
