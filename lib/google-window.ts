/** Carries Google's answer from its window to the one that asked. */
export const GOOGLE_CHANNEL = "nai.google", GOOGLE_STATE = "nai.";
/**
 * Google sends its window back to our own address with the answer in the URL.
 * This runs there before anything else: it hands the answer over, clears it from
 * the address bar and closes. Without it, that window would just open the app again.
 */
export const catchGoogle = `(function(){var q=new URLSearchParams(location.hash.slice(1)),s=q.get("state")||"";if(s.indexOf("${GOOGLE_STATE}")!==0)return;history.replaceState(null,"",location.pathname);document.documentElement.dataset.google="back";var c=new BroadcastChannel("${GOOGLE_CHANNEL}");c.onmessage=function(e){if(e.data&&e.data.got===s)window.close()};c.postMessage({state:s,idToken:q.get("id_token"),error:q.get("error")})})()`;
