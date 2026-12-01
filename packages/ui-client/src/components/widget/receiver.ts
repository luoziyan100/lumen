/**
 * [INPUT]: sanitize.ts 的 CDN_WHITELIST;宿主注入的 CSS 变量块
 * [OUTPUT]: buildReceiverSrcdoc —— receiver HTML(供 emit 成 public/ 同源页;勿再当 srcdoc);
 *           WIDGET_DIAG 走查打点(csp/error/finalize/appended);
 *           finalize 吃 src(CDN + lumenwidget:) 与可执行内联脚本，非 JS 数据脚本（如 application/json）留在 DOM 中供脚本按 id 读取;同内容幂等且拒绝旧世代异步脚本;
 *           lumenwidget: 脚本带 crossOrigin=anonymous 加载(scheme 回 ACAO:*),运行期报错才有原文而非 "Script error.";CORS 加载失败就去掉 crossOrigin 重载一次;
 *           WIDGET_PARAMS 参数单向进页:finalize 带的初值在执行脚本前设成只读冻结的 window.lumenParams,之后每条 params 消息替换它并派发 lumen:params(detail=全部当前值)
 * [POS]: widget/ 沙箱壳 —— CSP + 高度同步 + 链接拦截 + Esc 捕获转发(WIDGET_ESCAPE) + __widgetSendMessage(只在用户刚点过或按过键的 SEND_WINDOW_MS 内放行，脚本自发的一律丢弃);
 *       主题变量见 themeVars.ts;THEME.fillHeight 切岛内滚动(阅读器/解读放大)vs hidden(对话/解读跟高),退出 fillHeight 时重置 _lastH 并主动重报自然高度;
 *       控件去系统外观以吃 inline 背景,滑块/勾选/单选保留系统外观(否则浅档连轨道都看不见)
 * [PROTOCOL]: 变更时更新此头部,然后检查 CLAUDE.md
 *
 * 为何不 srcdoc:父页 CSP(script-src 'self')会继承进 srcdoc,掐死本页内联 bootstrap,
 * 症状=标题在父 React 画出、iframe 身子空白。必须同源独立导航(/widget-receiver.html)。
 */

import { CDN_WHITELIST } from './sanitize'

/** How long after a trusted pointer or key event in the widget a __widgetSendMessage still counts as the person's act */
export const SEND_WINDOW_MS = 5000

export const WIDGET_RESIZE = 'lumen-widget:resize'
export const WIDGET_READY = 'lumen-widget:ready'
export const WIDGET_UPDATE = 'lumen-widget:update'
export const WIDGET_FINALIZE = 'lumen-widget:finalize'
export const WIDGET_THEME = 'lumen-widget:theme'
export const WIDGET_LINK = 'lumen-widget:link'
export const WIDGET_SEND = 'lumen-widget:sendMessage'
export const WIDGET_ESCAPE = 'lumen-widget:escape'
/** Host → page only: the current values of the widget's declared params; the page reads window.lumenParams and listens for lumen:params */
export const WIDGET_PARAMS = 'lumen-widget:params'
/** 走查仪表:CSP violation / onerror / finalize 计数,抬宿主 */
export const WIDGET_DIAG = 'lumen-widget:diag'

/**
 * 构建 receiver srcdoc。iframe 全程存活,内容经 postMessage 推送:
 * update=流式视觉预览;finalize=完整 HTML 并执行 script。
 */
export function buildReceiverSrcdoc(styleBlock: string, isDark: boolean): string {
  const cspDomains = CDN_WHITELIST.map((d) => `https://${d}`).join(' ')
  const csp = [
    "default-src 'none'",
    `script-src 'unsafe-inline' lumenwidget: ${cspDomains}`,
    `script-src-elem 'unsafe-inline' lumenwidget: ${cspDomains}`,
    "style-src 'unsafe-inline'",
    "style-src-attr 'unsafe-inline'",
    "style-src-elem 'unsafe-inline'",
    'img-src * data: blob:',
    'font-src * data:',
    "connect-src 'none'",
  ].join('; ')

  const receiverScript = `(function(){
var root=document.getElementById('__root');
var _t=null,_first=true,_lastH=0,_fill=false,_finalizeGeneration=0,_lastFinalHtml=null;
function _diag(kind,extra){
  var o={type:'${WIDGET_DIAG}',kind:String(kind||'')};
  if(extra){for(var k in extra)o[k]=extra[k];}
  try{parent.postMessage(o,'*');}catch(e){}
}
document.addEventListener('securitypolicyviolation',function(e){
  _diag('csp',{directive:String(e.violatedDirective||''),blocked:String(e.blockedURI||''),disposition:String(e.disposition||'')});
});
window.addEventListener('error',function(e){
  _diag('error',{message:String(e.message||''),src:String(e.filename||''),line:e.lineno||0,column:e.colno||0});
});
window.addEventListener('unhandledrejection',function(e){
  var r=e.reason;_diag('error',{message:'Unhandled rejection: '+String(r&&r.message||r),src:'',line:0,column:0});
});
function _h(){
  if(_t)clearTimeout(_t);
  _t=setTimeout(function(){
    var r=root.getBoundingClientRect();
    var h=Math.ceil(r.height);
    if(h>0&&h!==_lastH){_lastH=h;parent.postMessage({type:'${WIDGET_RESIZE}',height:h,first:_first},'*');}
    _first=false;
  },60);
}
var _ro=new ResizeObserver(_h);
_ro.observe(root);

/* In a conversation: overflow hidden and the host follows the height; reader fillHeight pins the viewport, so the island must scroll itself */
function setFillScroll(on){
  var prev=_fill;
  _fill=!!on;
  var r=document.documentElement,b=document.body;
  r.style.overflow=b.style.overflow=_fill?'auto':'hidden';
  r.style.height=b.style.height=_fill?'100%':'';
  /* Leaving fillHeight: force a fresh natural-height report back to the host even if the value matches a stale measurement */
  if(prev&&!_fill){_lastH=0;_h();}
}

function applyHtml(html){root.innerHTML=html;_h();}

function _setParams(v){
  if(!v||typeof v!=='object')return null;
  var o={};for(var k in v)o[k]=v[k];
  Object.freeze(o);
  try{Object.defineProperty(window,'lumenParams',{value:o,writable:false,configurable:true});}catch(e){}
  return o;
}
function finalizeHtml(html,generation,params){
  html=String(html||'');
  var seq=typeof generation==='number'&&isFinite(generation)?generation:_finalizeGeneration+1;
  if(seq<_finalizeGeneration||html===_lastFinalHtml){
    _diag('finalize-skip',{reason:seq<_finalizeGeneration?'stale':'duplicate'});
    return;
  }
  _finalizeGeneration=seq;
  _lastFinalHtml=html;
  _setParams(params);
  var tmp=document.createElement('div');
  tmp.innerHTML=html;
  var ss=tmp.querySelectorAll('script');
  var scripts=[];
  for(var i=0;i<ss.length;i++){
    var st=(ss[i].getAttribute('type')||'').trim().toLowerCase();
    var exec=!st||st==='module'||st==='text/javascript'||st==='application/javascript'||st==='text/ecmascript'||st==='application/ecmascript';
    if(!ss[i].src&&!exec)continue;
    scripts.push({src:ss[i].src||'',text:ss[i].textContent||'',attrs:[]});
    for(var j=0;j<ss[i].attributes.length;j++){
      var a=ss[i].attributes[j];
      if(a.name!=='src')scripts[scripts.length-1].attrs.push({name:a.name,value:a.value});
    }
    ss[i].remove();
  }
  var visualHtml=tmp.innerHTML;
  if(root.innerHTML!==visualHtml)root.innerHTML=visualHtml;
  var cdnScripts=scripts.filter(function(s){return !!s.src});
  var inlineScripts=scripts.filter(function(s){return !s.src&&s.text});
  _diag('finalize',{found:scripts.length,cdn:cdnScripts.length,inline:inlineScripts.length});
  /* Inline scripts should be hoisted by the host into lumenwidget: src; textContent here is only a dev fallback */
  function _appendInline(){
    if(seq!==_finalizeGeneration)return;
    for(var k=0;k<inlineScripts.length;k++){
      var s=document.createElement('script');
      s.textContent=inlineScripts[k].text;
      for(var j=0;j<inlineScripts[k].attrs.length;j++)s.setAttribute(inlineScripts[k].attrs[j].name,inlineScripts[k].attrs[j].value);
      root.appendChild(s);
      _diag('appended',{src:'inline',len:(inlineScripts[k].text||'').length});
    }
    _h();
  }
  if(cdnScripts.length===0){_appendInline();}
  else{
    var _pending=cdnScripts.length;
    function _onCdnDone(){_pending--;if(_pending<=0)_appendInline()}
    function _load(script,cors){
      var n=document.createElement('script');
      n.async=false;
      if(cors)n.crossOrigin='anonymous';
      n.src=script.src;
      n.onload=_onCdnDone;
      n.onerror=function(){if(cors)_load(script,false);else _onCdnDone()};
      for(var j=0;j<script.attrs.length;j++){
        if(script.attrs[j].name!=='onload'&&script.attrs[j].name!=='crossorigin')n.setAttribute(script.attrs[j].name,script.attrs[j].value);
      }
      root.appendChild(n);
      _diag('appended',{src:n.src||'cdn',len:0});
    }
    for(var i=0;i<cdnScripts.length;i++)_load(cdnScripts[i],cdnScripts[i].src.indexOf('lumenwidget:')===0);
  }
  _h();
}

window.addEventListener('message',function(e){
  if(!e.data)return;
  switch(e.data.type){
    case '${WIDGET_UPDATE}': applyHtml(e.data.html); break;
    case '${WIDGET_FINALIZE}': finalizeHtml(e.data.html,e.data.generation,e.data.params); setTimeout(_h,150); break;
    case '${WIDGET_PARAMS}':
      var _p=_setParams(e.data.params);
      if(_p){var _d={};for(var k in _p)_d[k]=_p[k];window.dispatchEvent(new CustomEvent('lumen:params',{detail:Object.freeze(_d)}));}
      break;
    case '${WIDGET_THEME}':
      var r=document.documentElement,v=e.data.vars;
      if(v)for(var k in v)r.style.setProperty(k,v[k]);
      if(typeof e.data.isDark==='boolean'){
        r.className=e.data.isDark?'dark':'light';
        /* only: stops WKWebView / system dark mode from re-skinning a light document (which loses inline colors) */
        r.style.colorScheme=e.data.isDark?'only dark':'only light';
      }
      if(typeof e.data.fillHeight==='boolean')setFillScroll(e.data.fillHeight);
      setTimeout(_h,100);
      break;
  }
});

document.addEventListener('click',function(e){
  var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;
  if(!a)return;var h=a.getAttribute('href');
  if(!h||h.charAt(0)==='#')return;
  e.preventDefault();
  parent.postMessage({type:'${WIDGET_LINK}',href:h},'*');
});

/* A widget speaks for the person only right after the person touched it: a trusted pointer or key event in this document within SEND_WINDOW_MS.
   Script cannot forge isTrusted, so a widget that calls __widgetSendMessage on load or on a timer sends nothing */
var _touched=-Infinity;
function _touch(e){if(e.isTrusted)_touched=Date.now()}
window.addEventListener('pointerdown',_touch,true);
window.addEventListener('keydown',function(e){
  if(e.key==='Escape'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){
    parent.postMessage({type:'${WIDGET_ESCAPE}'},'*');
    return;
  }
  _touch(e);
},true);
window.__widgetSendMessage=function(t){
  if(typeof t!=='string'||t.length>500)return;
  if(Date.now()-_touched>${SEND_WINDOW_MS})return;
  parent.postMessage({type:'${WIDGET_SEND}',text:t},'*');
};

parent.postMessage({type:'${WIDGET_READY}'},'*');
})();`

  const darkClass = isDark ? 'dark' : 'light'
  const scheme = isDark ? 'only dark' : 'only light'
  return `<!DOCTYPE html><html class="${darkClass}" style="color-scheme:${scheme}"><head>
<meta charset="utf-8"/>
<meta http-equiv="Content-Security-Policy" content="${csp}"/>
<style>
/* The content island defaults to a solid light surface; only light stops system dark mode from wiping author/inline colors */
html,body{margin:0;padding:0;overflow:hidden;}
html.light,html:not(.dark){color-scheme:only light;background:#ffffff;}
html.dark{color-scheme:only dark;background:#14161c;}
body{
  font-family:system-ui,-apple-system,sans-serif;
  color:var(--color-text-primary,#211f1c);
  background:transparent;
}
/* Let buttons take an inline background (WebKit ignores it with appearance:auto) */
button,input,select,textarea{-webkit-appearance:none;appearance:none;}
/* Sliders and checkboxes need no inline background, and without system appearance even the track vanishes on light: give it back */
input[type=range],input[type=checkbox],input[type=radio]{-webkit-appearance:auto;appearance:auto;}
#__root{min-height:1px;}
${styleBlock}
</style>
</head><body>
<div id="__root"></div>
<script>${receiverScript}</script>
</body></html>`
}
