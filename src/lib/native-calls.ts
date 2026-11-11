// Local compatibility facade; production imports the existing nirvana-calls module.
export { nativeCallsPlugin, useNativeCallsPlugin, setNativeVoiceBusy, outsideQuietHours, buildNativeSchedule, syncNativeSchedule, parseNativeAction, nativeAnswerReadiness, createNativeActionDrainer } from './nirvana-calls';
export type { NativeCall, ScheduledNativeCall, NativeCallStatus, NativeCallAction, NativeCallsPlugin } from './nirvana-calls';
