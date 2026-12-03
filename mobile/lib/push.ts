// Push registration: asks for permission once, then stores the device's FCM
// token in push_tokens so notifications-dispatch can reach this phone.
// Nothing is faked: if the OS denies permission or the token is unavailable,
// the app simply has no push row and in-app notifications still work.
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import { Platform } from "react-native";
import { supabase } from "./supabase";

export async function registerPushToken(userId: string): Promise<void> {
  if (Platform.OS === "web" || !userId) return;
  try {
    if (!Device.isDevice) return;

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "MINDOS",
        importance: Notifications.AndroidImportance.HIGH,
      });
    }

    let status = (await Notifications.getPermissionsAsync()).status;
    if (status !== "granted") {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== "granted") return;

    const token = (await Notifications.getDevicePushTokenAsync()).data as unknown as string;
    if (!token || typeof token !== "string") return;

    await supabase.from("push_tokens").upsert(
      { user_id: userId, token, platform: Platform.OS, updated_at: new Date().toISOString() },
      { onConflict: "user_id,token" },
    );
  } catch {
    // A missing token is not an error the user should see; push is best effort.
  }
}
