/* Static Valibot schemas aligned with @stuhelper/sdk (notifications) */
import * as v from "valibot";

export const s_NotificationSettings: v.GenericSchema = v.pipe(v.strictObject({ "read_retention_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(15552000)), "unread_retention_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(31536000)), "aggregation_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(31536000)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)) }), v.check((val) => Object.keys(val).length <= 1000));

export const notificationsSchemas: Record<string, v.GenericSchema> = {
  "NotificationSettings": s_NotificationSettings,
};
