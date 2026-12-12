import { CSP_NONCE } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { AppComponent } from "./app/app.component";
import { appConfig } from "./app/app.config";

// Reuse a Tauri-approved stylesheet nonce for Angular's runtime-inserted component styles.
const styleNonce =
  document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][nonce]')?.nonce ??
  document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ??
  document.querySelector<HTMLStyleElement>("style[nonce]")?.nonce ??
  null;

bootstrapApplication(AppComponent, {
  ...appConfig,
  providers: [...appConfig.providers, { provide: CSP_NONCE, useValue: styleNonce }],
}).catch((err) => console.error(err));
