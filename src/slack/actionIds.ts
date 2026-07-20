/**
 * Single source of truth for every Slack action_id / callback_id / view id used
 * across block builders, action handlers, and modals. Importing from here
 * (instead of repeating string literals) is what keeps a button's action_id
 * and its handler's registration guaranteed to match.
 */
export const ActionIds = {
  markWatered: 'mark_watered',
  openWaterModal: 'open_water_modal',
  soilDry: 'soil_dry',
  soilSlightlyDamp: 'soil_slightly_damp',
  soilDamp: 'soil_damp',
  soilWet: 'soil_wet',
  remindTomorrow: 'remind_tomorrow',
  snoozeOpen: 'snooze_open',
  viewHistory: 'view_history',
  viewProfile: 'view_profile',
  uploadPhoto: 'upload_photo',
  somethingWrong: 'something_wrong',
  symptomsImproving: 'symptoms_improving',
  symptomsWorsening: 'symptoms_worsening',
  scheduleFollowUp: 'schedule_follow_up',
  correctIdentification: 'correct_identification',
} as const;

export const ViewIds = {
  waterModal: 'water_modal',
  adminModal: 'admin_modal',
} as const;

export const CommandNames = {
  plants: '/plants',
  plant: '/plant',
  watered: '/watered',
  soil: '/soil',
  snooze: '/snooze',
  plantNote: '/plant-note',
  plantDoctor: '/plant-doctor',
  plantPhoto: '/plant-photo',
  plantHistory: '/plant-history',
  plantAdmin: '/plant-admin',
} as const;

/** Private metadata key used to thread plantId through modal open -> submit. */
export const WATER_MODAL_METADATA_PLANT_ID = 'plantId';
