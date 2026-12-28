export function applyRuntimeEnv() {
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = "file:./dev.db";
  }
  if (!process.env.AUTH_SECRET) {
    process.env.AUTH_SECRET =
      process.env.SESSION_SECRET || "metalwork-crm-dev-secret-change-me";
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = process.env.AUTH_SECRET;
  }
  if (!process.env.PORT) {
    process.env.PORT = "3000";
  }
  process.env.HOSTNAME = process.env.HOSTNAME || "0.0.0.0";
}
