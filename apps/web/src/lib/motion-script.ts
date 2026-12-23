export const MOTION_KEY = "electrorex.motion";

/** Runs before the first paint, so nothing moves for an instant when it should not. */
export const MOTION_SCRIPT = `try{var m=localStorage.getItem("${MOTION_KEY}")}catch(e){}document.documentElement.dataset.motion=m||(matchMedia("(prefers-reduced-motion: reduce)").matches?"off":"on")`;
