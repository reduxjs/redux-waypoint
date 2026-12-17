import { useState } from 'react'

export default function SaveButton() {
  const [saved, setSaved] = useState(false)

  return (
    <button type="button" className="save-book" aria-pressed={saved} onClick={() => setSaved(!saved)}>
      <svg
        viewBox="0 0 20 20"
        width="17"
        height="17"
        aria-hidden="true"
        fill={saved ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      >
        <path d="M4 2h12v16l-6-4-6 4Z" />
      </svg>
      {saved ? 'Saved' : 'Save to list'}
    </button>
  )
}
