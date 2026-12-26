"use strict";
// Theme -> stylesheet. The __cdb_ functions are ported from claude-desktop-extra
// (patches/core/add_feature_custom_themes.nim), MIT License, Copyright (c) Patrick Jaja.
// Their golden output is in tests/fixtures/themes/.
require("./scenes"); // sets globalThis.__cdbBackdropScenes

let __cdb_dark = false;
const __cdb_isDark = () => __cdb_dark;

function __cdb_hslHex(t){var m=/^\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*$/.exec(String(t||""));if(!m)return null;var h=(+m[1])%360,sa=+m[2]/100,l=+m[3]/100,c=(1-Math.abs(2*l-1))*sa,x=c*(1-Math.abs((h/60)%2-1)),mm=l-c/2,r=0,g=0,b=0;if(h<60){r=c;g=x}else if(h<120){r=x;g=c}else if(h<180){g=c;b=x}else if(h<240){g=x;b=c}else if(h<300){r=x;b=c}else{r=c;b=x}function q(v){v=Math.round((v+mm)*255);v=v<0?0:v>255?255:v;return (v<16?"0":"")+v.toString(16)}return "#"+q(r)+q(g)+q(b)}
function __cdb_chromeHex(vars){if(!vars)return null;var v=vars["--claude-background-color"];if(typeof v==="string"&&/^#[0-9a-f]{6}$/i.test(v.trim()))return v.trim();return __cdb_hslHex(vars["--bg-100"])||__cdb_hslHex(vars["--bg-000"])}
function __cdb_toCss(v){
if(typeof v==="string")return v;
if(Array.isArray(v))return v.filter(function(x){return typeof x==="string"}).join("\n");
return "";
}
// The custom CSS a resolved theme would apply.
// Message styles (ours, not the fork's). The selectors are claude.ai's, the same in Chat and Code.
const MESSAGES={user:"[data-cds=UserMessage] .cds-message-bubble",claude:"[data-cds=AssistantMessage] [data-cds=Prose]"};
const DECLARATIONS={background:"background",color:"color",radius:"border-radius",border:"border",shadow:"box-shadow",fontStyle:"font-style",fontWeight:"font-weight"};
function __cdb_messageCss(t,v){
let out="";
for(const mode of ["light","dark"])for(const who in MESSAGES){
const style={...(t.messageStyle&&t.messageStyle[who]),...(v[mode]&&v[mode].messageStyle&&v[mode].messageStyle[who])};
const decls=Object.keys(DECLARATIONS).filter(k=>style[k]).map(k=>DECLARATIONS[k]+":"+style[k]+"!important");
if(!decls.length)continue;
// the app's own bubble has padding; Claude's reply has none, and needs it once it is boxed
if(who==="claude"&&(style.background||style.border))decls.push("padding:var(--cds-message-bubble-pad-y,8px) var(--cds-message-bubble-pad-x,12px)!important");
const sel="[data-mode="+mode+"] "+MESSAGES[who];
out+=sel+"{"+decls.join(";")+"}";
if(style.color)out+=sel+" :is(p,li,h1,h2,h3,h4,h5,h6,strong,em,blockquote,td,th,a){color:"+style.color+"!important}";
}
return out;
}
function __cdb_customCss(t){var v=__cdb_variants(t);return v?__cdb_toCss(t.customCss)||__cdb_toCss(v.light&&v.light.customCss):""}
function __cdb_isVarMap(o){
if(!o||typeof o!=="object")return false;
for(var k in o){if(k.indexOf("--")===0)return true}
return false;
}
// Build "k:v !important;..." for every --token in a flat var map, then append the
// derived --accent-main-*/-secondary-* aliases + --always-black/--always-white so
// legacy themes and our element overrides resolve even though stock has no main-*.
function __cdb_block(vars){
var out=[];
for(var k in vars){
if(k.indexOf("--")===0)out.push(k+":"+vars[k]+" !important");
// Mirror the bg ramp under --cdb-bg-*. Nothing upstream declares those names, so they
// inherit into every subtree untouched and give the inner-scope re-assert below a
// mode-correct value to point at (see the SCOPE section in __cdb_buildCss).
if(k.indexOf("--bg-")===0)out.push("--cdb-"+k.slice(2)+":"+vars[k]);
}
out.push("--accent-main-000:var(--accent-000)");
out.push("--accent-main-100:var(--accent-brand)");
out.push("--accent-main-200:var(--accent-200)");
out.push("--accent-main-900:var(--accent-900)");
out.push("--accent-secondary-000:var(--accent-pro-000)");
out.push("--accent-secondary-100:var(--accent-pro-100)");
out.push("--accent-secondary-200:var(--accent-pro-200)");
out.push("--accent-secondary-900:var(--accent-pro-900)");
out.push("--always-black:0 0% 0% !important");
out.push("--always-white:0 0% 100% !important");
return out.join(";");
}
function __cdb_mergeVars(base,over){var o={},k;for(k in (base||{}))o[k]=base[k];for(k in (over||{}))o[k]=over[k];return o}
function __cdb_ownVariants(t){
if(t.light||t.dark)return {light:t.light||{},dark:t.dark||{}};
if(__cdb_isVarMap(t))return {light:t,dark:t};
return {light:{},dark:{}};
}
function __cdb_variants(t){
if(!t||typeof t!=="object")return null;
if(t.light||t.dark)return {light:t.light||t.dark,dark:t.dark||t.light};
if(__cdb_isVarMap(t))return {light:t,dark:t};
return null;
}
function __cdb_cdsMix(a){var p={150:85,200:70,250:55,300:40,350:25,400:12},k,o="";for(k in p)o+="--cds-neutral-"+k+":color-mix(in srgb,hsl(var("+a+")) "+p[k]+"%,hsl(var(--text-500)))!important;";return o}
function __cdb_themeBackdropId(t){
if(!t||typeof t!=="object")return "";
var b=t.backdrop||(t.light&&t.light.backdrop);
if(typeof b==="string")return (b==="off"||b==="none")?"":b;
if(b&&typeof b==="object")return b.scene||b.id||"";
return "";
}
function __cdb_resolveBackdrop(cfg,theme){
var raw=(cfg&&typeof cfg.activeBackdrop==="string")?cfg.activeBackdrop.trim():"";
var scenes=globalThis.__cdbBackdropScenes;
if(raw==="off"||raw==="none")return {override:"off",effective:null,spec:null,json:"null"};
if(raw&&raw!=="auto"){
var overSpec=scenes&&scenes.buildSpec?scenes.buildSpec(raw):null;
if(overSpec){
var j1="null";try{j1=JSON.stringify(overSpec)}catch(e){j1="null"}
return {override:overSpec.id,effective:overSpec.id,spec:overSpec,json:j1};
}
}
var tb=theme&&(theme.backdrop||(theme.light&&theme.light.backdrop));
if(tb&&scenes&&scenes.buildSpec){
var tSpec=scenes.buildSpec(tb);
if(tSpec){
var j2="null";try{j2=JSON.stringify(tSpec)}catch(e){j2="null"}
return {override:null,effective:tSpec.id,spec:tSpec,json:j2};
}
}
return {override:null,effective:null,spec:null,json:"null"};
}
// Opt-in Chat appearance only: leave the editor, dock cards and hit targets alone.
// These backing/fade testids are from ion-dist v5.11492.5; current builds hold the composer in [data-code-composer-column]. Do not clear every
// descendant's background: approval cards and the rounded input need their fill.
function __cdb_chatComposerCss(cfg){
if(!cfg||cfg.transparentChatComposer!==true)return "";
var css=".dframe-root :is([data-chat-input-container],[data-code-composer-column],[data-testid=transcript-bottom-fade],[data-testid=transcript-bottom-backing-start],[data-testid=transcript-bottom-backing-end],[data-testid=transcript-bottom-gap],[data-testid=chat-column] [data-disclaimer]){background:transparent!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}"
+".dframe-root :is([data-chat-input-container],[data-code-composer-column])::before,.dframe-root :is([data-chat-input-container],[data-code-composer-column])::after{background:transparent!important;box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}"
+".dframe-root :is([data-chat-input-container],[data-code-composer-column]) :is([data-composer-card-holder],:is(.rounded-composer,[data-cds-part=composer-card]):has([data-cds=ChatComposer])){background:transparent!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}"
+".dframe-root :is([data-chat-input-container],[data-code-composer-column]) [data-cds=ChatComposerChin]{background:transparent!important;box-shadow:none!important}";
if(cfg.frostedReplyField===true)return css
+".dframe-root :is([data-chat-input-container],[data-code-composer-column]) [data-cds=ChatComposer]{background:transparent!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}"
+".dframe-root :is([data-chat-input-container],[data-code-composer-column]) :is(.rounded-composer,[data-cds-part=composer-card]):has([data-cds=ChatComposerEditor]){background:color-mix(in srgb,hsl(var(--bg-100)) 35%,transparent)!important;backdrop-filter:blur(var(--engine-glass-blur,20px)) saturate(1.2)!important;-webkit-backdrop-filter:blur(var(--engine-glass-blur,20px)) saturate(1.2)!important}";
return css
+".dframe-root :is([data-chat-input-container],[data-code-composer-column]) [data-cds=ChatComposer]{border-radius:var(--cds-radius-composer,14px)!important;background:color-mix(in srgb,hsl(var(--bg-100)) 30%,transparent)!important;backdrop-filter:blur(var(--engine-glass-blur,20px)) saturate(1.2)!important;-webkit-backdrop-filter:blur(var(--engine-glass-blur,20px)) saturate(1.2)!important}"
+".dframe-root :is([data-chat-input-container],[data-code-composer-column]) :is(.rounded-composer,[data-cds-part=composer-card]):has([data-cds=ChatComposerEditor]){background:color-mix(in srgb,hsl(var(--bg-100)) 35%,transparent)!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}";
}
function __cdb_backdropCss(){
return ""
+".dframe-root:where([data-engine-backdrop-on]) .dframe-content,.dframe-root:where([data-engine-backdrop-on]) .dframe-main,.dframe-root:where([data-engine-backdrop-on]) main.dframe-main,.dframe-root:where([data-engine-backdrop-on]) .dframe-content-inner,.dframe-root:where([data-engine-backdrop-on]) .dframe-content-inner::before,.dframe-root:where([data-engine-backdrop-on]) [data-testid=\"chat-column\"],.dframe-root:where([data-engine-backdrop-on]) [data-claude-chat-column],.dframe-root:where([data-engine-backdrop-on]) [data-testid=\"chat-column\"] [data-autoscroll-container],.dframe-root:where([data-engine-backdrop-on]) .epitaxy-root{background:transparent!important;background-color:transparent!important}"
+".dframe-root:where([data-engine-backdrop-on]) .dframe-content{isolation:isolate!important}"
+".dframe-root:where([data-engine-backdrop-on]) .dframe-content>[data-engine-backdrop]{top:0!important}"
+".dframe-root:where([data-engine-backdrop-on]){--tile-page-ground:transparent!important}"
+".dframe-root:where([data-engine-backdrop-on]) .tiles-shell:not(.is-moving){--tile-page-ground:transparent!important;--tile-shell-ground:transparent!important;background:transparent!important}"
// Chat's sticky input container is an outer shell, not the rounded field.
// Clear only its backing layers; cards, focus rings and the field keep their fill.
+".dframe-root:where([data-engine-backdrop-on]) :is([data-chat-input-container],[data-testid=transcript-bottom-fade],[data-testid=transcript-bottom-backing-start],[data-testid=transcript-bottom-backing-end],[data-testid=transcript-bottom-gap],[data-testid=chat-column] [data-disclaimer]){background:transparent!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}"
+".dframe-root:where([data-engine-backdrop-on]) [data-chat-input-container]::before,.dframe-root:where([data-engine-backdrop-on]) [data-chat-input-container]::after{background:transparent!important;box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}"
+".dframe-root:where([data-engine-backdrop-on]) [data-chat-input-container] :where([data-composer-card-holder],[data-cds=ChatComposer],.rounded-composer:has([data-cds=ChatComposer])){background:transparent!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}"
+".dframe-root:where([data-engine-backdrop-on]) [data-chat-input-container] [data-cds=ChatComposerChin]{background:transparent!important;box-shadow:none!important}"
+".dframe-root:where([data-engine-backdrop-on]) [data-cds-dock-masked] :where(.in-data-cds-dock-masked\\:bg-page,.in-data-cds-dock-masked\\:bg-ground){background:transparent!important}"
+".dframe-root:where([data-engine-backdrop-on]) :is([data-transcript-fade-strip],[data-scroll-fade],[data-docked-column-edge],.epitaxy-top-scrim,.epitaxy-bottom-scrim){background-image:none!important;background:transparent!important}"
+".dframe-root:where([data-engine-backdrop-on]) :is([data-code-composer-column],[data-docked-column-backing],[data-docked-column-edge],.epitaxy-titlebar){--epitaxy-transcript-surface:transparent!important;background-color:transparent!important}"
+".dframe-root:where([data-engine-backdrop-on]) [data-cds=Toolbar]>[data-cds-part=toolbar-ground],.dframe-root:where([data-engine-backdrop-on]) [data-cds=Page] [data-cds-part=page-header-ground]{background-color:transparent!important;background-image:none!important}"
+".dframe-root:where([data-engine-glass]):not([data-engine-glass-unsuited]){--cdb-glass-fill:color-mix(in srgb,var(--engine-glass-tint,hsl(var(--bg-100))) calc(var(--engine-glass-opacity,0.38) * 100%),transparent);--cdb-glass-fill-elevated:color-mix(in srgb,var(--engine-glass-tint,hsl(var(--bg-000))) calc(min(var(--engine-glass-opacity,0.38) + 0.16,0.9) * 100%),transparent);--cdb-glass-filter:blur(var(--engine-glass-blur,14px)) saturate(1.2)}"
+".dframe-root:where([data-engine-glass])[data-engine-glass-unsuited]{--cdb-glass-fill:color-mix(in srgb,hsl(var(--bg-100)) calc(var(--engine-glass-opacity,0.38) * 100%),transparent);--cdb-glass-fill-elevated:color-mix(in srgb,hsl(var(--bg-000)) calc(min(var(--engine-glass-opacity,0.38) + 0.16,0.9) * 100%),transparent);--cdb-glass-filter:blur(var(--engine-glass-blur,14px)) saturate(1.2)}"
+".dframe-root:where([data-engine-backdrop-on])[data-engine-glass-unsuited] [data-engine-backdrop]::after{content:\"\";position:absolute;inset:0;background:hsl(var(--bg-100) / 0.48);pointer-events:none}"
+".dframe-root:where([data-engine-backdrop-on]) [data-engine-backdrop] svg .cdb-flank-l{transform-origin:0px 1000px;transform:translateX(var(--cdb-flank-lx,0px)) scale(var(--cdb-flank-scale,1))}"
+".dframe-root:where([data-engine-backdrop-on]) [data-engine-backdrop] svg .cdb-flank-r{transform-origin:1600px 1000px;transform:translateX(var(--cdb-flank-rx,0px)) scale(var(--cdb-flank-scale,1))}"
+".dframe-root:where([data-engine-backdrop-on]) [data-engine-backdrop] svg .cdb-flank-lt{transform-origin:0px 0px;transform:translate(var(--cdb-flank-lx,0px),var(--cdb-hud-top,0px)) scale(var(--cdb-flank-scale,1))}"
+".dframe-root:where([data-engine-backdrop-on]) [data-engine-backdrop] svg .cdb-flank-rt{transform-origin:1600px 0px;transform:translate(var(--cdb-flank-rx,0px),var(--cdb-hud-top,0px)) scale(var(--cdb-flank-scale,1))}"
+".dframe-root:where([data-engine-backdrop-on]) [data-engine-backdrop] svg .cdb-pane-c{transform-origin:800px 1000px;transform:translateX(var(--cdb-pane-cx,0px)) scale(var(--cdb-flank-scale,1))}"
+".dframe-root:where([data-engine-glass]) .dframe-sidebar,:where([data-darker]) .dframe-root:where([data-engine-glass]) .dframe-sidebar,.dframe-root:where([data-engine-glass]):where([data-darker]) .dframe-sidebar{background-color:var(--cdb-glass-fill)!important;background-image:none!important;backdrop-filter:var(--cdb-glass-filter)!important;-webkit-backdrop-filter:var(--cdb-glass-filter)!important}"
+".dframe-root:where([data-engine-glass]) :where([data-user-message-bubble],[data-testid=\"start-card-environments\"],[data-testid=\"start-card-setup\"],.rounded-composer:has([data-cds=ChatComposerEditor])){background-color:var(--cdb-glass-fill-elevated)!important;backdrop-filter:var(--cdb-glass-filter)!important;-webkit-backdrop-filter:var(--cdb-glass-filter)!important}";
}
function __cdb_buildCss(cfg,theme,name){
var v=__cdb_variants(theme);
if(!v)return null;
// Emit light first, dark second so dark wins on a specificity tie (both single-class/attr).
var css=":root,[data-mode=light]{"+__cdb_block(v.light)+"}";
css+=".darkTheme,[data-mode=dark],.dark{"+__cdb_block(v.dark)+"}";
// Documents without a mode attribute (the local window shell around the content view) would
// otherwise resolve the LIGHT block in dark mode and paint a light frame around the app.
// Give :root the variant of the effective app mode; an explicit [data-mode=light] still wins.
if(__cdb_isDark())css+=":root:not([data-mode=light]){"+__cdb_block(v.dark)+"}";
// Element overrides (emit ONCE; reference semantic tokens so they are mode-correct).
css+=""
+"html,body{color:var(--claude-foreground-color)!important}"
+"#root,[id=root]{background:hsl(var(--bg-000))!important}"
+".dframe-sidebar{background-color:hsl(var(--bg-200))!important;--df-web-sidebar-bg:hsl(var(--bg-200))!important}"
+".dframe-content,.dframe-main,main.dframe-main{background-color:hsl(var(--bg-100))!important}"
+".dframe-root{--df-z1:var(--bg-100)!important;--df-z2:var(--bg-200)!important;--df-sidebar-bg:hsl(var(--bg-200))!important;--df-surface-primary:hsl(var(--bg-100))!important;--df-hover:hsl(var(--text-000) / 0.06)!important;--df-selected:hsl(var(--text-000) / 0.12)!important}"
+"[data-darker] .dframe-sidebar{background-color:hsl(var(--bg-300))!important;--df-web-sidebar-bg:hsl(var(--bg-300))!important}"
+__cdb_backdropCss()
+":root,.cds-root,.epitaxy-root,[data-mode=dark],[data-mode=light]{--cds-page-bg:hsl(var(--bg-200))!important;--cds-fizzy-lake-color-sidebar:hsl(var(--bg-200))!important;--cds-surface-0:hsl(var(--bg-200))!important;--cds-surface-1:hsl(var(--bg-100))!important;--cds-surface-2:hsl(var(--bg-100))!important;--cds-surface-3:hsl(var(--bg-000))!important;--cds-surface-panel:hsl(var(--bg-100))!important;--cds-surface-popover:hsl(var(--bg-000))!important;--surface-primary:hsl(var(--bg-100))!important;--surface-primary-elevated:hsl(var(--bg-000))!important;--surface-popover:hsl(var(--bg-000))!important;--surface-panel:hsl(var(--bg-100))!important;--surface-hud:hsl(var(--bg-200))!important;--cds-text-primary:hsl(var(--text-000))!important;--cds-text-secondary:hsl(var(--text-200))!important;--cds-text-muted:hsl(var(--text-400))!important;--cds-border:hsl(var(--border-200) / 0.18)!important;--cds-clay:hsl(var(--accent-brand))!important}"
+":root,.cds-root,.epitaxy-root,[data-mode=dark],[data-mode=light]{--cds-neutral-450:hsl(var(--text-500))!important;--cds-neutral-500:hsl(var(--text-500))!important;--cds-neutral-550:color-mix(in srgb,hsl(var(--text-500)) 65%,hsl(var(--text-300)))!important;--cds-neutral-600:color-mix(in srgb,hsl(var(--text-500)) 40%,hsl(var(--text-300)))!important;--cds-neutral-650:color-mix(in srgb,hsl(var(--text-500)) 20%,hsl(var(--text-300)))!important;--cds-neutral-700:hsl(var(--text-300))!important;--cds-neutral-750:color-mix(in srgb,hsl(var(--text-300)) 60%,hsl(var(--text-000)))!important;--cds-neutral-800:color-mix(in srgb,hsl(var(--text-300)) 30%,hsl(var(--text-000)))!important;--cds-neutral-900:hsl(var(--text-000))!important;--cds-fill-primary:hsl(var(--text-000))!important;--cds-fill-primary-hover:hsl(var(--text-200))!important;--cds-on-primary:hsl(var(--bg-000))!important;--cds-fill-accent:hsl(var(--accent-100))!important;--cds-fill-accent-hover:color-mix(in srgb,hsl(var(--accent-100)) 85%,hsl(var(--text-000)))!important;--cds-text-accent:hsl(var(--accent-000))!important;--cds-bg-accent:hsl(var(--accent-900))!important;--cds-border-accent:hsl(var(--accent-100) / 0.5)!important;--cds-radio-group-card-selected:hsl(var(--accent-900))!important;--cds-on-accent:hsl(var(--oncolor-100))!important;--cds-fill-brand:hsl(var(--brand-000))!important;--cds-fill-brand-hover:hsl(var(--accent-brand))!important;--cds-clay-emphasized:hsl(var(--brand-000))!important;--cds-on-brand:hsl(var(--oncolor-100))!important;--cds-fill-pro:hsl(var(--accent-pro-100))!important;--cds-fill-pro-hover:color-mix(in srgb,hsl(var(--accent-pro-100)) 85%,hsl(var(--text-000)))!important;--cds-text-pro:hsl(var(--accent-pro-000))!important;--cds-bg-pro:hsl(var(--accent-pro-900))!important;--cds-border-pro:hsl(var(--accent-pro-100) / 0.5)!important;--cds-on-pro:hsl(var(--oncolor-100))!important;--cds-fill-danger:hsl(var(--danger-100))!important;--cds-fill-danger-hover:color-mix(in srgb,hsl(var(--danger-100)) 85%,hsl(var(--text-000)))!important;--cds-text-danger:hsl(var(--danger-000))!important;--cds-bg-danger:hsl(var(--danger-900))!important;--cds-border-danger:hsl(var(--danger-100) / 0.5)!important;--cds-on-danger:hsl(var(--oncolor-100))!important;--cds-fill-success:hsl(var(--success-100))!important;--cds-fill-success-hover:color-mix(in srgb,hsl(var(--success-100)) 85%,hsl(var(--text-000)))!important;--cds-text-success:hsl(var(--success-000))!important;--cds-bg-success:hsl(var(--success-900))!important;--cds-border-success:hsl(var(--success-100) / 0.5)!important;--cds-on-success:hsl(var(--oncolor-100))!important;--cds-text-warning:hsl(var(--warning-000))!important;--cds-bg-warning:hsl(var(--warning-900))!important;--cds-border-warning:hsl(var(--warning-100) / 0.5)!important}"
+".epitaxy-top-scrim{background:linear-gradient(hsl(var(--bg-100)),transparent)!important}"
+".epitaxy-bottom-scrim{background:linear-gradient(transparent,hsl(var(--bg-100)))!important}"
+".bg-white{background-color:hsl(var(--bg-000))!important}"
+".text-black{color:hsl(var(--text-000))!important}"
+".container{background:linear-gradient(to bottom,hsl(var(--bg-100)),hsl(var(--bg-000)))!important}"
+".container:before{border-color:hsl(var(--border-300) / 0.3)!important}"
+".input-box textarea{color:var(--claude-foreground-color)!important}"
+".input-box textarea::placeholder{color:var(--claude-text-500)!important}"
+".secondary{color:var(--claude-secondary-color)!important}"
+"input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),textarea,[contenteditable=true],.ProseMirror{background:transparent!important;color:hsl(var(--text-000))!important;border-color:transparent!important}"
+"[type=text]:focus,[type=email]:focus,[type=url]:focus,[type=password]:focus,[type=number]:focus,[type=search]:focus,textarea:focus,select:focus,[multiple]:focus{--tw-ring-color:hsl(var(--accent-100))!important;border-color:hsl(var(--accent-100))!important}"
+"::placeholder{color:hsl(var(--text-400))!important}"
+"[role=dialog],[role=menu],[role=listbox],[role=tooltip]{background:hsl(var(--bg-100))!important;color:hsl(var(--text-000))!important;border-color:hsl(var(--border-200) / 0.18)!important}"
+"hr{border-color:hsl(var(--border-200) / 0.25)!important}"
+"[type=checkbox]:checked{background-color:hsl(var(--accent-brand))!important;border-color:hsl(var(--accent-brand))!important}"
+"::selection{background:hsl(var(--accent-brand) / 0.3)!important}"
+"*{scrollbar-width:auto!important}"
+"::-webkit-scrollbar{width:6px!important;height:6px!important}"
+"::-webkit-scrollbar-thumb{background:hsl(var(--accent-brand) / 0.5)!important;border-radius:3px!important}"
+"::-webkit-scrollbar-thumb:hover{background:hsl(var(--accent-brand) / 0.7)!important}"
+"::-webkit-scrollbar-track{background:transparent!important}"
+"svg{color:inherit}"
+".nc-drag{color:hsl(var(--text-000))!important}"
+"a,button,[role=tab],[role=menuitem]{transition:background-color .15s ease,box-shadow .15s ease,border-color .15s ease!important}"
+".darkTheme [role=dialog],[data-mode=dark] [role=dialog]{box-shadow:0 0 0 1px hsl(var(--accent-brand) / 0.35),0 12px 40px rgba(0,0,0,0.5),0 0 30px hsl(var(--accent-brand) / 0.1)!important}"
+".darkTheme [role=menu],.darkTheme [role=listbox],[data-mode=dark] [role=menu],[data-mode=dark] [role=listbox]{box-shadow:0 0 0 1px hsl(var(--accent-brand) / 0.3),0 8px 24px rgba(0,0,0,0.4)!important}"
+".darkTheme button:not([disabled]):hover,[data-mode=dark] button:not([disabled]):hover{box-shadow:0 0 12px hsl(var(--accent-brand) / 0.3)!important}";
// CDS neutral ramp, page side (0..400). Upstream inverts --cds-neutral-* per mode (dark:
// neutral-0 = gray-900, neutral-900 = gray-0), so "N" means "N/900 from the page toward the
// text" in BOTH modes. Our --bg-* is lightest-first in both modes, hence a per-mode ladder;
// the text side (450..900) lives in the shared block above because --text-* is already
// mode-correct. --cds-alpha-*, --cds-border*, tooltip and segmented-control tokens derive
// from --cds-neutral-900 upstream (hsl(from ...)) and follow without a line of their own.
// Light first, dark second: dark wins on a specificity tie, and the :is() forms give it
// (0,2,0) over the light rule's bare .cds-root on the same element.
var cdsLight="--cds-neutral-0:hsl(var(--bg-000))!important;--cds-neutral-10:hsl(var(--bg-100))!important;--cds-neutral-20:hsl(var(--bg-200))!important;--cds-neutral-30:hsl(var(--bg-300))!important;--cds-neutral-40:hsl(var(--bg-300))!important;--cds-neutral-50:hsl(var(--bg-400))!important;--cds-neutral-60:hsl(var(--bg-400))!important;--cds-neutral-70:hsl(var(--bg-400))!important;--cds-neutral-80:hsl(var(--bg-500))!important;--cds-neutral-90:hsl(var(--bg-500))!important;--cds-neutral-100:hsl(var(--bg-500))!important;"+__cdb_cdsMix("--bg-500")+"--cds-fill-field:hsl(var(--bg-000) / 0.5)!important;--cds-fill-secondary:hsl(var(--bg-000) / 0.1)!important";
var cdsDark="--cds-neutral-0:hsl(var(--bg-300))!important;--cds-neutral-10:hsl(var(--bg-200))!important;--cds-neutral-20:hsl(var(--bg-200))!important;--cds-neutral-30:hsl(var(--bg-100))!important;--cds-neutral-40:hsl(var(--bg-100))!important;--cds-neutral-50:hsl(var(--bg-100))!important;--cds-neutral-60:hsl(var(--bg-100))!important;--cds-neutral-70:hsl(var(--bg-100))!important;--cds-neutral-80:hsl(var(--bg-000))!important;--cds-neutral-90:hsl(var(--bg-000))!important;--cds-neutral-100:hsl(var(--bg-000))!important;"+__cdb_cdsMix("--bg-000")+"--cds-fill-field:var(--cds-alpha-1)!important;--cds-fill-secondary:var(--cds-alpha-2)!important";
css+=":root,[data-mode=light],.cds-root,.epitaxy-root{"+cdsLight+"}";
css+=".darkTheme,[data-mode=dark],.dark,:is(.darkTheme,[data-mode=dark],.dark) :is(.cds-root,.epitaxy-root),:is(.cds-root,.epitaxy-root):is(.darkTheme,[data-mode=dark],.dark){"+cdsDark+"}";
if(__cdb_isDark())css+=":root:not([data-mode=light]),:root:not([data-mode=light]) :is(.cds-root,.epitaxy-root){"+cdsDark+"}";
// SCOPE: upstream's desktop frame RE-SCOPES --bg-100 inside the chat subtree --
// `.dframe-content-inner{--bg-100:var(--df-bg-page-hsl)}` -- and --df-bg-page-hsl is a
// hardcoded stock gray on .dframe-root (e.g. `0 0% 5.5%` for dark + darker-default).
// Custom properties resolve per element: a declaration ON an element always beats an
// inherited value, !important or not, so the var blocks above (html scope) never reach
// past that container. Everything in the chat view that paints from --bg-100 therefore
// stayed stock near-black under a custom theme: the conversation header gradient
// (from-bg-100), the "Quick answer" band (from-bg-100 via-bg-100/90 to-bg-100/0) and
// the disclaimer strip (bg-bg-100). Re-assert the bg ramp at that scope from the
// --cdb-bg-* mirrors (which nothing re-scopes, so no var cycle is possible), and put
// the frame's own page-bg token on the theme so anything derived from it follows.
// Only tokens present in BOTH variants are re-asserted: a mirror missing in one mode
// would be invalid-at-computed-value-time there and would blank the surface instead.
var bgKeys=[],bk;
for(bk in v.light){if(bk.indexOf("--bg-")===0&&v.dark[bk])bgKeys.push(bk)}
if(bgKeys.length){
var reassert=[];
for(var bi=0;bi<bgKeys.length;bi++)reassert.push(bgKeys[bi]+":var(--cdb-"+bgKeys[bi].slice(2)+")!important");
css+=".dframe-content-inner{"+reassert.join(";")+"}";
}
if(v.light["--bg-100"]&&v.dark["--bg-100"]){
css+=".dframe-root{--df-bg-page-hsl:var(--cdb-bg-100)!important;--df-bg-page:hsl(var(--cdb-bg-100))!important}";
// Tabbed side panel: a code theme with its own ground puts its colours in the pane's inline style;
// !important beats inline. Upstream derives the strip and fence shades from --code-theme-bg.
css+=".dframe-root [data-pane-root][data-code-theme-ground]{--code-theme-light-bg:hsl(var(--cdb-bg-100))!important;--code-theme-dark-bg:hsl(var(--cdb-bg-100))!important;--code-theme-bg:hsl(var(--cdb-bg-100))!important;--strip-end-ground:var(--code-theme-sunk-bg)!important}";
}
var font=(theme&&theme.chatFont)||(v.light&&v.light.chatFont)||(cfg&&cfg.chatFont),fontFlag=false;
if(font){
css+="html .font-claude-response-body,html .font-claude-response-title,html .font-claude-response,[data-user-message-bubble],[data-user-message-bubble] *{font-family:"+font+"!important}";
css+=":root{--theme-font-override:1}";
fontFlag=true;
}
css+=__cdb_messageCss(theme,v);
// customCss: top-level and per-theme (string or array). Supported as before.
var themeExtra=__cdb_customCss(theme);
if(themeExtra&&!(cfg&&cfg.noCustomCss))css+="\n"+themeExtra;
// Spinner spec: the active theme's `spinner` object (per-theme or flat-shared).
var spinnerJson="null",spec=(theme&&theme.spinner)||(v.light&&v.light.spinner)||null;
if(spec){try{spinnerJson=JSON.stringify(spec)}catch(e){spinnerJson="null"}}
var bd=__cdb_resolveBackdrop(cfg,theme);
// Spinner animation keyframes ship via insertCSS (SPINNER_INJECTION_NOTES 4) for
// EVERY animation name, whether or not THIS theme uses one: shapes switch live, so
// the sheet on the page must already carry the keyframes the next shape may want.
// "flip" is a two-frame sprite cycle - the injector renders <g data-cdb-frame="1|2">
// and the steps() pair below shows one frame at a time, ~2 frames/sec.
css+="@keyframes cdbSpin{to{transform:rotate(360deg)}}";
css+="@keyframes cdbBounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-12%)}}";
css+="@keyframes cdbPulse{0%,100%{opacity:1}50%{opacity:.45}}";
css+="@keyframes cdbFlipA{from{opacity:1}to{opacity:0}}";
css+="@keyframes cdbFlipB{from{opacity:0}to{opacity:1}}";
css+="svg[data-cdb-spinner].cdb-anim-spin{animation:cdbSpin 1s linear infinite;transform-origin:50% 50%;transform-box:view-box}";
css+="svg[data-cdb-spinner].cdb-anim-bounce{animation:cdbBounce .8s ease-in-out infinite;transform-origin:50% 50%;transform-box:fill-box}";
css+="svg[data-cdb-spinner].cdb-anim-pulse{animation:cdbPulse 1.2s ease-in-out infinite}";
css+="svg[data-cdb-spinner].cdb-anim-flip [data-cdb-frame=\"1\"]{animation:cdbFlipA 1s steps(2,jump-none) infinite}";
css+="svg[data-cdb-spinner].cdb-anim-flip [data-cdb-frame=\"2\"]{animation:cdbFlipB 1s steps(2,jump-none) infinite}";
css+="@media (prefers-reduced-motion:reduce){svg[data-cdb-spinner],svg[data-cdb-spinner] [data-cdb-frame]{animation:none!important}svg[data-cdb-spinner].cdb-anim-flip [data-cdb-frame=\"2\"]{opacity:0!important}}";
css+=__cdb_chatComposerCss(cfg);
return {css:css,font:fontFlag,spinnerJson:spinnerJson,backdropJson:bd.json,backdrop:bd.override,effectiveBackdrop:bd.effective,chrome:{light:__cdb_chromeHex(v.light),dark:__cdb_chromeHex(v.dark),lightText:__cdb_hslHex((v.light||{})["--text-200"]),darkText:__cdb_hslHex((v.dark||{})["--text-200"])}};
}

// Animations off: our own spinner and backdrop hold still; Claude's animations are left alone.
const STILL = "svg[data-cdb-spinner],svg[data-cdb-spinner] *,[data-engine-backdrop],[data-engine-backdrop] *{animation:none!important}" +
  "svg[data-cdb-spinner].cdb-anim-flip [data-cdb-frame=\"2\"]{opacity:0!important}";

// A scene is an inline SVG, so its <style> applies to the whole page (paper-garden's ".flex" swayed the app's
// layout, plotter-tide's "path" emptied its icons). Every selector is held to the backdrop.
function scoped(svg) {
  const held = svg.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/g, (_all, open, rules, close) => open +
    rules.replace(/\/\*[\s\S]*?\*\//g, "").replace(/([^{}]+)\{/g, (rule, before) => {
      const sel = before.trim();
      if (sel[0] === "@" || /^(?:(?:from|to|[\d.]+%)\s*,?\s*)+$/.test(sel)) return rule; // at-rules and keyframe steps
      return sel.split(",").map((x) => "[data-engine-backdrop] " + x.trim()).join(",") + "{";
    }) + close);
  // keyframe names cannot be held by a selector, so they get a prefix
  const frames = new Set([...held.matchAll(/@keyframes\s+([\w-]+)/g)].map((x) => x[1]));
  return held.replace(/(@keyframes\s+)([\w-]+)/g, "$1cdbk-$2").replace(/(animation(?:-name)?\s*:)([^;}"]*)/g, (_all, prop, value) =>
    prop + value.replace(/(?<![\w.-])[a-zA-Z_][\w-]*(?![\w(-])/g, (w) => (frames.has(w) ? "cdbk-" + w : w)));
}

// Scenes with a single drawing, by that drawing, so one a theme borrowed for a slot is still recognised.
const registry = globalThis.__cdbBackdropScenes;
const oneMode = new Map(registry.list().map((s) => registry.get(s.id)).filter((s) => !s.lightSvg && !s.darkSvg).map((s) => [s.svg, s]));

// A scene drawn only for the other mode is washed out and hard to read over. Its twin is the same scene drawn
// for this one, so that shows in its place; with no twin, nothing does. -> {backdrop, hidden: scene left off}
function forMode(backdrop, dark) {
  const drawn = backdrop && ((dark ? backdrop.darkSvg : backdrop.lightSvg) || backdrop.svg);
  const one = oneMode.get(drawn);
  if (!one || one.window !== (dark ? "light" : "dark")) return { backdrop };
  const twin = one.twin && registry.buildSpec(one.twin);
  if (!twin) return { backdrop: null, hidden: one };
  // the glass follows the drawing, unless the theme chose its own
  const glass = JSON.stringify(backdrop.glass) === JSON.stringify(registry.buildSpec(one.id).glass) ? twin.glass : backdrop.glass;
  return { backdrop: { ...backdrop, id: twin.id, title: twin.title, svg: twin.svg, lightSvg: null, darkSvg: null, glass } };
}

// The scene that would apply but draws nothing in this mode: {title, mode it does draw in}, or null.
function hiddenBackdrop(theme, opts) {
  if (!theme) return null;
  const { hidden } = forMode(__cdb_resolveBackdrop({ activeBackdrop: opts.backdrop || "" }, theme).spec, !!opts.dark);
  return hidden ? { title: hidden.title, mode: hidden.window } : null;
}

// theme: resolved (no "extends"). -> {css, chrome, spinner, backdrop}, or null if it has no colors.
function build(theme, opts) {
  __cdb_dark = !!opts.dark;
  const out = __cdb_buildCss({ activeBackdrop: opts.backdrop || "",
    noCustomCss: opts.customCss === false, transparentChatComposer: !!(opts.frostPanel || opts.frostField), frostedReplyField: !!opts.frostField }, theme);
  if (!out) return null;
  let spinner = JSON.parse(out.spinnerJson);
  if (spinner && opts.animations === false) { spinner = { ...spinner }; delete spinner.animation; delete spinner.paths2; }
  const { backdrop } = forMode(JSON.parse(out.backdropJson), !!opts.dark);
  for (const k of ["svg", "lightSvg", "darkSvg"]) if (backdrop && typeof backdrop[k] === "string") backdrop[k] = scoped(backdrop[k]);
  return { css: out.css + (opts.animations === false ? STILL : ""), chrome: out.chrome, spinner, backdrop };
}

// One entry per scene: a twin pair is listed under its light id. mode: "light", "dark" or "both".
const scenes = () => registry.list().filter((s) => !(s.twin && s.window === "dark")).map((s) => ({
  id: s.id,
  // the one pair whose names do not say they are one
  title: s.id === "honu-lagoon" ? s.title + " / " + registry.get(s.twin).title : s.title,
  mode: s.twin ? "both" : s.window,
  ...(s.twin ? { twin: s.twin } : {}),
}));

module.exports = { build, scenes, hiddenBackdrop, customCss: __cdb_customCss, hslHex: __cdb_hslHex };
