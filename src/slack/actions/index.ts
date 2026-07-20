import type { App } from '@slack/bolt';
import { registerSoilConditionActions } from '@/slack/actions/soilConditionActions';
import { registerWateringActions } from '@/slack/actions/wateringActions';
import { registerHealthActions } from '@/slack/actions/healthActions';
import { registerViewActions } from '@/slack/actions/viewActions';

export function registerActions(app: App): void {
  registerSoilConditionActions(app);
  registerWateringActions(app);
  registerHealthActions(app);
  registerViewActions(app);
}
