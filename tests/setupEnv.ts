// Runs before each test file. Provides dummy-but-valid env values so getEnv()
// never throws in tests, and points DATABASE_URL at the shared test SQLite
// file created by globalSetup.ts.
process.env.SLACK_BOT_TOKEN ??= 'xoxb-test-token';
process.env.SLACK_SIGNING_SECRET ??= 'test-signing-secret';
process.env.SLACK_APP_TOKEN ??= 'xapp-test-token';
process.env.SLACK_SOCKET_MODE ??= 'true';
process.env.SLACK_NOTIFICATION_CHANNEL ??= 'C_TEST_CHANNEL';
process.env.ANTHROPIC_API_KEY ??= 'test-anthropic-key';
process.env.ANTHROPIC_MODEL ??= 'claude-sonnet-5';
process.env.DATABASE_URL ??= `file:${__dirname}/tmp/test.db`;
process.env.OFFICE_TIMEZONE ??= 'America/Los_Angeles';
process.env.NOTIFICATION_HOUR ??= '12';
process.env.WEEKEND_NOTIFICATIONS_ALLOWED ??= 'false';
process.env.PLANT_ADMIN_SLACK_IDS ??= 'U_ADMIN';
process.env.PHOTO_STORAGE_DIR ??= `${__dirname}/tmp/photos`;
process.env.PHOTO_PUBLIC_BASE_URL ??= 'http://localhost:3000/photos';
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL ??= 'silent';
