import type { App } from '@slack/bolt';
import { registerPlantsCommand } from '@/slack/commands/plants';
import { registerPlantCommand } from '@/slack/commands/plant';
import { registerWateredCommand } from '@/slack/commands/watered';
import { registerSoilCommand } from '@/slack/commands/soil';
import { registerSnoozeCommand } from '@/slack/commands/snooze';
import { registerPlantNoteCommand } from '@/slack/commands/plantNote';
import { registerPlantDoctorCommand } from '@/slack/commands/plantDoctor';
import { registerPlantPhotoCommand } from '@/slack/commands/plantPhoto';
import { registerPlantHistoryCommand } from '@/slack/commands/plantHistory';
import { registerPlantAdminCommand } from '@/slack/commands/plantAdmin';

export function registerCommands(app: App): void {
  registerPlantsCommand(app);
  registerPlantCommand(app);
  registerWateredCommand(app);
  registerSoilCommand(app);
  registerSnoozeCommand(app);
  registerPlantNoteCommand(app);
  registerPlantDoctorCommand(app);
  registerPlantPhotoCommand(app);
  registerPlantHistoryCommand(app);
  registerPlantAdminCommand(app);
}
