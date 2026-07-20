import { describe, it, expect } from 'vitest';
import { requireAdmin, isAdmin, UnauthorizedError } from '@/services/authorizationService';

// Case 23: unauthorized user accesses an admin command
describe('authorizationService', () => {
  it('allows the configured admin (PLANT_ADMIN_SLACK_IDS=U_ADMIN in test env)', async () => {
    await expect(requireAdmin('U_ADMIN', 'test_action')).resolves.toBeUndefined();
    expect(await isAdmin('U_ADMIN')).toBe(true);
  });

  it('rejects a non-admin Slack user with a typed error', async () => {
    await expect(requireAdmin('U_RANDOM_EMPLOYEE', 'plant_admin_command')).rejects.toBeInstanceOf(UnauthorizedError);
    expect(await isAdmin('U_RANDOM_EMPLOYEE')).toBe(false);
  });
});
