// The pre-hydration history patch as a testable string: layout.tsx inlines it before hydration.
// Only replaceState is patched — the framework's fragment-stripping writes go through it — while
// pushState (real navigations) keeps its native behavior.
export const HISTORY_PATCH = `(function(){const original=history.replaceState.bind(history);history.replaceState=function(state,unused,url){if(url!=null&&location.hash!==""){try{const next=new URL(url,location.href);if(next.hash===""&&next.pathname===location.pathname&&next.search===location.search){next.hash=location.hash;url=next.pathname+next.search+next.hash;}}catch(e){}}return original(state,unused,url);};})();`;
