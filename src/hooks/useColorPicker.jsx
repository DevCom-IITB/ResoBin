import { useMemo } from 'react'
import { useSelector } from 'react-redux'

import { hash } from 'helpers'
import { selectTheme } from 'store/settingsSlice'
import { palette } from 'styles'

const useColorPicker = () => {
  const theme = useSelector(selectTheme)
  const paletteTheme = palette[theme] ?? palette.dark

  const randomizeId = useMemo(
    () => Math.floor(Math.random() * paletteTheme.length),
    [paletteTheme.length]
  )

  if (!paletteTheme) {
    throw new Error(`No palette theme found for ${theme}`)
  }

  const colorPicker = (id = randomizeId) =>
    paletteTheme[id % paletteTheme.length]

  return colorPicker
}

export default useColorPicker

export const useTimetableColors = (savedCodes, draftCodes = []) => {
  const theme = useSelector(selectTheme)
  const colors = palette[theme] ?? palette.dark
  const assigned = new Map()
  const used = new Set()

  // Give saved courses first choice so previewing a draft keeps their colors stable.
  const codes = new Set([...savedCodes].sort().concat([...draftCodes].sort()))
  codes.forEach((code) => {
    const preferred = hash(code) % colors.length
    const next = [...colors.slice(preferred), ...colors.slice(0, preferred)]
      .find((color) => !used.has(color)) ?? colors[preferred]
    assigned.set(code, next)
    used.add(next)
  })
  return assigned
}
