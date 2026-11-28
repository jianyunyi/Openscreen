import { useI18n } from "@/contexts/I18nContext";

/** Commercial/brand copy lives outside the 15 locale JSON files on purpose: only zh / en are
 *  maintained for it, and every other locale falls back to English. */
export function useIsZh(): boolean {
	const { locale } = useI18n();
	return locale.toLowerCase().startsWith("zh");
}

export function brandNameFor(isZh: boolean): string {
	return isZh ? "纸雀" : "ZhiQue";
}

/** Pick the zh or en string. */
export function pick<T>(isZh: boolean, zh: T, en: T): T {
	return isZh ? zh : en;
}

/** For callbacks and toasts outside render: I18nProvider mirrors the locale onto <html lang>. */
export function isZhNow(): boolean {
	if (typeof document === "undefined") return false;
	return (document.documentElement.lang || "").toLowerCase().startsWith("zh");
}
