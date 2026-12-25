(() => {
  if (document.getElementById("cdx-hello")) return "already";
  const b = document.createElement("div");
  b.id = "cdx-hello"; b.textContent = "cdx: hello";
  document.documentElement.appendChild(b);
  if (window.cdx) window.cdx.invoke("hello", "ping", "page").then((r) => { b.textContent = "cdx: " + r; }, (e) => { b.textContent = "cdx: " + e.message; });
})()
