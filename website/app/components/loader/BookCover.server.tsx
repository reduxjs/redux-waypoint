import type { ReactNode } from 'react'

const covers: Record<number, ReactNode> = {
  // Eversion
  1: (
    <>
      <path fill="#f69968" d="M0 0H38V54H0Z" />
      <circle cx="21" cy="21" r="13" fill="#ffe6a4" />
      <path fill="#cf5543" d="M0 15L8 21L14 33L30 32L38 18V54H0Z" />
      <path fill="#8e3642" d="M0 21L12 32H30L38 26V54H0Z" />
      <path fill="#ffb571" d="M13 32H30L22 35H28L17 39H23L13 43L17 37H12L19 34Z" />
      <path fill="#362138" d="M21 17V29H15ZM22 21L27 29H22ZM13 30H29L25 33H17ZM0 33L28 48L38 41V54H0Z" />
    </>
  ),
  // Chasm City
  2: (
    <>
      <path fill="#a8efdc" d="M0 0H38V54H0Z" />
      <path fill="#4ab6ae" d="M11 14H15V20H18V31H22V23H24V10H28V54H11Z" />
      <path fill="#136c79" d="M0 0H7V12H11V23H14V31L20 44L27 26V15H30V4H38V54H0Z" />
      <path fill="#112e48" d="M0 5L9 11V26L13 30V37L21 47L27 34V26H31V10L38 3V54H0Z" />
      <path fill="none" stroke="#112e48" strokeWidth="2" d="M8 23Q19 28 33 23" />
      <path stroke="#ffe292" d="M7 14V20M7 22V24M11 31V36M33 17V22M30 28V32" />
    </>
  ),
  // Revelation Space
  3: (
    <>
      <path fill="#302054" d="M0 0H38V54H0Z" />
      <path stroke="#f4e5ff" strokeLinecap="round" d="M8 9h.5M20 13h.5M32 4h.5M33 40h.5M13 47h.5M9 19h.5" />
      <circle cx="28" cy="10" r="3" fill="#ffad80" />
      <circle cx="20" cy="30" r="12" fill="#bca3ff" />
      <path fill="#7047b1" d="M9.6 36A12 12 0 0 0 30.4 24Q17 21 9.6 36" />
      <path fill="none" stroke="#ffad80" strokeWidth="1.5" d="M8.5 26C-13 40 42 32 43 21" />
    </>
  ),
}

export default function BookCover({ id }: { id: number }) {
  return (
    <svg className="book-cover" viewBox="0 0 38 54" aria-hidden="true">
      {covers[id]}
      <path fill="#000" opacity=".2" d="M0 0H4V54H0Z" />
      <path stroke="#fff" opacity=".35" d="M3 0V54" />
    </svg>
  )
}
