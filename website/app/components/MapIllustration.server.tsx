/** The survey dial and plotted route frame the unmodified project mark. */
export default function MapIllustration() {
  return (
    <div className="survey" aria-hidden="true">
      <svg viewBox="0 0 720 540" fill="none" stroke="currentColor">
        <defs>
          <pattern id="survey-grid" x="48" y="79" width="96" height="96" patternUnits="userSpaceOnUse">
            <path d="M0 0H96V96H0Z" strokeWidth=".7" opacity=".28" />
            <path d="M0 6V0H6M90 0H96V6M96 90V96H90M6 96H0V90" />
          </pattern>
          <path
            id="route"
            d="M40 436C96 431 74 357 139 354S208 394 252 347L447 202C482 188 511 221 544 186S547 109 598 93"
          />
        </defs>
        <path fill="url(#survey-grid)" stroke="none" d="M0 -300H950V840H0Z" />
        <g stroke="var(--paper)" strokeWidth="8">
          <use href="#route" />
          <use href="#route" stroke="var(--accent)" strokeWidth="3.5" />
        </g>
        <g fill="var(--paper)" stroke="var(--accent)" strokeWidth="3.5">
          <circle cx="40" cy="436" r="8" />
          <circle cx="139" cy="354" r="6" />
          <circle cx="544" cy="186" r="6" />
        </g>
        <circle cx="598" cy="93" r="16" stroke="var(--marker)" />
        <circle cx="598" cy="93" r="10" stroke="var(--paper)" strokeWidth="3" fill="var(--marker)" />
        <g transform="translate(336 271)">
          <circle r="159" fill="var(--paper)" stroke="var(--accent)" strokeWidth="1.5" />
          <circle r="152" stroke="var(--accent)" strokeWidth="6" pathLength="360" strokeDasharray=".25 1.75" />
          <circle r="149" stroke="var(--accent)" strokeWidth="12" pathLength="360" strokeDasharray=".55 9.45" />
          <circle r="137" fill="#faf9f6" />
          <g fill="var(--ink)" stroke="none" textAnchor="middle">
            <text y="-179">N</text>
            <text x="181" y="5">
              E
            </text>
            <text y="192">S</text>
            <text x="-181" y="5">
              W
            </text>
          </g>
          <path d="M-6 -158L0 -172L6 -158Z" stroke="none" fill="var(--marker)" />
          <image href="/redux-waypoint-compass.svg" width="380" height="380" x="-190" y="-190" />
        </g>
      </svg>
    </div>
  )
}
