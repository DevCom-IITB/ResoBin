// Reference: www.usehooks.com/useLocalStorage
import { useCallback, useRef, useState } from 'react'

import { toast } from 'components/shared'

const useLocalStorage = (key, initialValue) => {
  const [storedValue, setStoredValue] = useState(() => {
    try {
      const item = window.localStorage.getItem(key)
      return item ? JSON.parse(item) : initialValue
    } catch (error) {
      toast({ status: 'error', content: error })
      return initialValue
    }
  })

  const latestValue = useRef(storedValue)
  const setValue = useCallback((value) => {
    try {
      const valueToStore =
        typeof value === 'function' ? value(latestValue.current) : value
      if (Object.is(valueToStore, latestValue.current)) return
      latestValue.current = valueToStore
      setStoredValue(valueToStore)
      window.localStorage.setItem(key, JSON.stringify(valueToStore))
    } catch (error) {
      toast({ status: 'error', content: error })
    }
  }, [key])
  return [storedValue, setValue]
}

export default useLocalStorage
