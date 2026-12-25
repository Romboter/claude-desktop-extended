"use strict";
// Channels for the Extensions page. The loader owns the logic (globalThis.__cdx.api); this only exposes it
// to claude pages, whose sender URL the loader has already checked.
exports.start = (api) => {
  const core = () => globalThis.__cdx.api;
  api.handle("list", () => core().list());
  api.handle("setEnabled", (_s, name, on, ack) => core().setEnabled(String(name), on === true, ack === true));
  api.handle("setOption", (_s, name, key, value) => core().setOption(String(name), String(key), value));
  api.handle("preview", (_s, input, sha) => core().preview(String(input), sha ? String(sha) : undefined));
  api.handle("previewData", (_s, name, bytes) => core().previewData(String(name), bytes));
  api.handle("catalog", () => core().catalog());
  api.handle("install", (_s, id) => core().install(String(id)));
  api.handle("resetOptions", (_s, name) => core().resetOptions(String(name)));
  api.handle("disableAll", () => core().disableAll());
  api.handle("reveal", (_s, name) => core().reveal(String(name)));
  api.handle("changelog", (_s, name) => core().changelog(String(name)));
  api.handle("openInfo", (_s, name) => core().openInfo(String(name)));
  api.handle("openSource", (_s, name) => core().openSource(String(name)));
  api.handle("setFavorite", (_s, name, on) => core().setFavorite(String(name), on === true));
  api.handle("dismissGuard", () => core().dismissGuard());
  api.handle("notice", () => core().notice());
  api.handle("noticeDone", (_s, name, key) => core().noticeDone(String(name), String(key)));
  api.handle("setTrustFolder", (ctx, on) => core().setTrustFolder(on === true));
  api.handle("openLog", () => core().openLog());
  api.handle("diagnostics", () => core().diagnostics());
  api.handle("uninstall", (_s, name, deleteData) => core().uninstall(String(name), deleteData === true));
  api.handle("discard", (_s, id) => core().discard(String(id)));
  api.handle("pickZip", () => core().pickZip());
  api.handle("openFolder", () => core().openFolder());
  api.handle("relaunch", () => core().relaunch());
};
