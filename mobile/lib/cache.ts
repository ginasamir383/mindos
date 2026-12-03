import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";

// Small offline layer: show the last known snapshot immediately, then replace it
// with live data. If the network call fails the snapshot stays on screen and the
// screen says it is offline instead of showing an empty state.
const PREFIX = "mindos.cache.";

export async function readCache<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function writeCache<T>(key: string, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {}
}

export function useCached<T>(key: string, fetcher: () => Promise<T>, initial: T) {
  const [data, setData] = useState<T>(initial);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const alive = useRef(true);

  const run = useCallback(async () => {
    const cached = await readCache<T>(key);
    if (alive.current && cached !== null) {
      setData(cached);
      setLoading(false);
    }
    try {
      const fresh = await fetcher();
      if (!alive.current) return;
      setData(fresh);
      setOffline(false);
      writeCache(key, fresh);
    } catch {
      if (alive.current) setOffline(true);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [key, fetcher]);

  useEffect(() => {
    alive.current = true;
    run();
    return () => {
      alive.current = false;
    };
  }, [run]);

  return { data, setData, loading, offline, refresh: run };
}
