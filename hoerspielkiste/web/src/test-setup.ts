import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Vitest läuft ohne globals; daher nach jedem Test explizit aufräumen.
afterEach(() => {
  cleanup();
  window.localStorage?.clear();
});
