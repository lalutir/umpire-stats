// Test-only values shared by playwright.config.ts (server side) and the test workers (which seed
// users into the same database and encrypt their TOTP secrets with the server's key). Not a secret.
export const E2E_APP_SECRET = 'e2e-only-app-secret-0123456789-abcdefghijklmnop';
