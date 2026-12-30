import { PropsWithChildren, useSyncExternalStore } from "react";
import { getLocale, subscribeLocale } from "./index";

/** Re-dibuja todo el contenido cuando cambia el idioma (los textos se leen al dibujar). */
export function LocaleBoundary({ children }: PropsWithChildren) {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  return <div key={locale} className="contents">{children}</div>;
}
