import { AppService } from 'src/app/services/app.service';

/**
 * After sign-in, AuthService.authentication() fetches the member's profile
 * asynchronously and stores it. CheckProfileStatusGuard reads that stored
 * profile, so navigating into the member area before it exists sends every
 * member to /v1/setup/profile. Resolve once the profile is stored (or after a
 * timeout, so the user is never stuck).
 */
export function waitForAuthProfile(app: AppService, timeoutMs = 8000, intervalMs = 150): Promise<void> {
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      const profile = app.authProfile;
      if ((profile && profile['success'] !== undefined) || Date.now() - start >= timeoutMs) {
        resolve();
      } else {
        setTimeout(tick, intervalMs);
      }
    };
    tick();
  });
}
