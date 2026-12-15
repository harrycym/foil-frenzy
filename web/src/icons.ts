// Drawn icons in the game's own style (chunky rounded strokes, two-tone). They use currentColor so CSS can tint them.
const svg = (body: string) =>
  `<svg class="ic-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  sound: svg(`<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" fill-opacity=".25"/><path d="M15.5 9a4 4 0 0 1 0 6M18.2 6.5a7.6 7.6 0 0 1 0 11"/>`),
  mute: svg(`<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" fill-opacity=".25"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>`),
  flame: svg(`<path d="M12 21.5c-4 0-6.6-2.6-6.6-6.2 0-3.4 2.4-5.2 3.6-8.3.6 1.8 1.6 2.8 2.7 3.3.2-2.8 1.5-5.3 3.6-7 .2 2.6 1.3 4.1 2.6 5.8 1.2 1.6 1.7 3.2 1.7 5 0 4.4-3.2 7.4-7.6 7.4z" fill="currentColor" fill-opacity=".3"/><path d="M12 21.5c-1.9 0-3.1-1.2-3.1-3 0-1.9 1.6-2.6 2.2-4.4 1 1.2 3.9 2 3.9 4.6 0 1.6-1.3 2.8-3 2.8z" fill="currentColor"/>`),
  shop: svg(`<rect x="3.5" y="5" width="11" height="15" rx="2" transform="rotate(-8 9 12.5)" fill="currentColor" fill-opacity=".2"/><rect x="9.5" y="4" width="11" height="15" rx="2" transform="rotate(8 15 11.5)" fill="currentColor" fill-opacity=".35"/><path d="M15.4 8.4l.9 2 2.1.3-1.5 1.5.4 2.1-1.9-1-1.9 1 .4-2.1-1.5-1.5 2.1-.3z" fill="currentColor"/>`),
  showroom: svg(`<path d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.6l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" fill="currentColor" fill-opacity=".3"/><path d="M5 21h14"/>`),
  book: svg(`<path d="M4 5.5c2.6-1 5.4-1 8 .8v13.5c-2.6-1.8-5.4-1.8-8-.8z" fill="currentColor" fill-opacity=".2"/><path d="M20 5.5c-2.6-1-5.4-1-8 .8v13.5c2.6-1.8 5.4-1.8 8-.8z" fill="currentColor" fill-opacity=".35"/>`),
  live: svg(`<path d="M13.5 2.5L5 13.5h6l-1.5 8 8.5-11h-6z" fill="currentColor" fill-opacity=".35"/>`),
  practice: svg(`<rect x="2.5" y="7" width="19" height="11" rx="5.5" fill="currentColor" fill-opacity=".2"/><path d="M7.5 10.5v4M5.5 12.5h4"/><circle cx="15.5" cy="11.2" r=".9" fill="currentColor"/><circle cx="17.8" cy="13.6" r=".9" fill="currentColor"/>`),
  wallet: svg(`<path d="M4 7.5h14.5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2H16" fill="currentColor" fill-opacity=".2"/><path d="M20.5 11.5h-4a1.8 1.8 0 0 0 0 3.6h4"/><circle cx="16.6" cy="13.3" r=".9" fill="currentColor"/>`),
  link: svg(`<path d="M10 14a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1 1"/><path d="M14 10a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1-1"/>`),
  coins: svg(`<ellipse cx="12" cy="7" rx="7" ry="3" fill="currentColor" fill-opacity=".3"/><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7"/><path d="M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>`),
  check: svg(`<path d="M5 12.5l4.2 4.2L19 7"/>`),
};

export type IconName = keyof typeof ICON;
export const icon = (n: IconName) => ICON[n];
