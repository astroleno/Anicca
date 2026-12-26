/** Small line drawings share the same weight as the dialogue wordmark. */
const drawings = {
  perspective: <>
    <circle cx="12" cy="12" r="9" />
    <path d="m16 8-2.5 5.5L8 16l2.5-5.5Z" />
  </>,
  overview: <>
    <path d="M7.6 14.5 11 7.8m2 0 3.4 6.7M9 17h6" />
    <circle cx="12" cy="5.5" r="2.5" />
    <circle cx="6" cy="17" r="3" />
    <circle cx="18" cy="17" r="3" />
  </>,
  more: <g fill="currentColor" stroke="none">
    {[5, 12, 19].map(x => <circle key={x} cx={x} cy="12" r="1.55" />)}
  </g>,
  reset: <path d="M4 10a8 8 0 1 1 1 6M4 4.5V10h5.5" />,
  write: <path d="m5 15 11-11a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Zm9-9 3 3M12 20h8" />,
  split: <>
    <path d="M12 19v-4c0-5-6-3-6-8m6 8c0-5 6-3 6-8"/>
    <circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/>
  </>,
  combine: <><circle cx="8.5" cy="12" r="6"/><circle cx="15.5" cy="12" r="6"/></>,
  poles: <path d="M3 12h18m-4-4 4 4-4 4M7 8l-4 4 4 4m5-10v12"/>,
  send: <path d="M12 20V4m-6.5 6.5L12 4l6.5 6.5" />
};

export function StageIcon({ name }: { name: keyof typeof drawings }) {
  return <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    {drawings[name]}
  </svg>;
}
