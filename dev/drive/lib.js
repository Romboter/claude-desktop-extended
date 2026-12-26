// Helpers available to every driver script.
const all = () => electron.webContents.getAllWebContents();
const page = all().find((w) => w.getURL().startsWith("https://claude.ai"));
const main = electron.BaseWindow.getAllWindows().filter((w) => w.isVisible()).sort((a, b) => b.getBounds().width - a.getBounds().width)[0];
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const js = (code) => page.executeJavaScript(code, true);
function key(keyCode, modifiers = []) { page.sendInputEvent({ type: "keyDown", keyCode, modifiers }); page.sendInputEvent({ type: "keyUp", keyCode, modifiers }); }
const click = (text) => js(`(()=>{const e=[...document.querySelectorAll('button,[role=button],[role=tab],a')].filter(e=>e.offsetParent!==null).find(e=>(e.getAttribute('aria-label')||e.textContent).trim()===${JSON.stringify(text)});if(!e)return 'no';e.click();return 'clicked'})()`);
// Window screenshot into the drive folder. A covered window stops painting, hence the throttling off and the double capture.
const shot = async (name, win = main) => {
  page.setBackgroundThrottling(false);
  const grab = async () => (await electron.desktopCapturer.getSources({ types: ["window"], thumbnailSize: win.getBounds() })).find((s) => s.id === win.getMediaSourceId());
  await grab(); await sleep(500);
  fs.writeFileSync(dir + name + ".png", (await grab()).thumbnail.toPNG());
  return dir + name + ".png";
};
const quit = () => { setTimeout(() => electron.app.exit(0), 300); return "bye"; };
