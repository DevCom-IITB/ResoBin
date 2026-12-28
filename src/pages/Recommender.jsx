import { ArrowsExpand, ChevronLeft, ExternalLink, Search, X } from '@styled-icons/heroicons-outline'
import { Modal, notification, Select, Tooltip } from 'antd'
import { desaturate, mix, readableColor } from 'polished'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Helmet } from 'react-helmet-async'
import { useDispatch, useSelector } from 'react-redux'
import { Link } from 'react-router-dom'
import { ThemeProvider } from 'styled-components/macro'

import addIcon from 'assets/images/recommender-add.png'
import chevronIcon from 'assets/svgs/recommender-chevron.svg'
import creditsIcon from 'assets/svgs/recommender-credits.svg'
import filterIcon from 'assets/svgs/recommender-filter.svg'
import gradeIcon from 'assets/svgs/recommender-grade.svg'
import nextIcon from 'assets/svgs/recommender-next.svg'
import personIcon from 'assets/svgs/recommender-person.svg'
import removeIcon from 'assets/svgs/recommender-remove.svg'
import slotIcon from 'assets/svgs/recommender-slot.svg'
import { CourseGradingContainer } from 'components/CourseGrading'
import { LoaderAnimation, PageContainer } from 'components/shared'
import TimetableLayout from 'components/Timetable/TimetableLayout'
import { API } from 'config/api'
import { cols } from 'data/timetable'
import { coursePageUrl } from 'helpers'
import { useLocalStorage, useTimetableColors } from 'hooks'
import { selectDepartments } from 'store/courseSlice'
import { getProfileAction, selectUserProfile, updateTimetable } from 'store/userSlice'
import { makeGradient, themes } from 'styles'

import './Recommender.css'

const days = [...cols, { id: 'col-6', title: 'Saturday' }, { id: 'col-7', title: 'Sunday' }]
const NO_INTERESTS = []
const NO_GROUPS = []
const NO_SLOTS = []
const NO_DEPARTMENTS = []
const ALL_COURSES = '__all__' // department picker value listing every running course
const ALL_COURSES_LIMIT = 2000 // the server's top_n cap
const EMPTY_DRAFT = []
const DEFAULT_GRADE_TERM = '2024/2' // Spring 2025 (academic year 2024-25, semester 2)
const COLLAPSED_CARDS = 4 // cards per group before "See all"
const normalizeInterests = (values) => [...new Map(values.map((value) => {
  const topic = value.trim().slice(0, 150)
  return [topic.toLowerCase(), topic]
})).values()].filter(Boolean).slice(0, 21)
const toolbarSelect = {
  dropdownClassName: 'rec-options rec-filter-options',
  dropdownMatchSelectWidth: false,
  size: 'small',
  suffixIcon: <img alt="" src={chevronIcon} />,
  showArrow: true,
}
const compactTags = {
  maxTagCount: 1,
  maxTagPlaceholder: (values) => (
    <span title={values.map(({ label }) => label).join(', ')}>+{values.length}</span>
  ),
}
const topicSelect = { ...toolbarSelect, ...compactTags, mode: 'tags' }
// Older saves kept a single department slug.
const savedDepartments = (discovery) => discovery?.departments ?? (discovery?.department ? [discovery.department] : NO_DEPARTMENTS)
const creditColors = {
  Core: '#998aff',
  Elective: '#c595ff',
  Minor: '#62d0b5',
  Honours: '#f987b5',
  HASMED: '#f6b574',
  STEM: '#79bbf3',
  Advanced: '#a9cf79',
}

function catalogCreditCategory(category) {
  const label = category?.trim()
  const tag = label?.toLowerCase().replace(/[.]/g, '') ?? ''
  const aliases = {
    core: 'Core', 'department core': 'Core',
    elective: 'Elective', electives: 'Elective',
    minor: 'Minor', minors: 'Minor',
    honor: 'Honours', honors: 'Honours', honour: 'Honours', honours: 'Honours',
    hasmed: 'HASMED', 'interdisciplinary hasmed course': 'HASMED',
    stem: 'STEM', 'interdisciplinary stem course': 'STEM',
    advanced: 'Advanced', 'advanced course': 'Advanced',
  }
  return (Object.hasOwn(aliases, tag) ? aliases[tag] : label) || 'Uncategorized'
}

function creditColor(category) {
  return Object.hasOwn(creditColors, category) ? creditColors[category] : '#a89bb9'
}

function dayColumn(value) {
  const day = String(value).trim().toLowerCase()
  return days.find(({ id, title }) => id === `col-${day}` || title.toLowerCase() === day)?.id
}

function minuteOfDay(time) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

function weeklyMinutes(division) {
  const latest = {}
  return [...division.slots]
    .sort((a, b) => a.startTime.localeCompare(b.startTime))
    .reduce((minutes, slot) => {
      const end = minuteOfDay(slot.endTime)
      const day = dayColumn(slot.day)
      const start = Math.max(minuteOfDay(slot.startTime), latest[day] || 0)
      latest[day] = Math.max(end, latest[day] || 0)
      return minutes + Math.max(0, end - start)
    }, 0)
}

function conflicts(first, second) {
  return first.some((slot) => second.some((busy) =>
    dayColumn(slot.day) === dayColumn(busy.day) &&
    minuteOfDay(slot.startTime) < minuteOfDay(busy.endTime) &&
    minuteOfDay(busy.startTime) < minuteOfDay(slot.endTime)
  ))
}

function clashDescription(code, slots, entries) {
  const overlapping = [...new Set(entries.filter((entry) => conflicts(slots, entry.slots)).map((entry) => entry.code))]
  return overlapping.length ? `${code} clashes with ${overlapping.join(', ')}.` : ''
}

// "5A", "5B" -> "5" (same slot, different days); labs and extras like "L1", "XC" stay as-is.
function slotGroup(name) {
  return /^\d+[A-Z]?$/.test(name) ? name.replace(/[A-Z]$/, '') : name
}

function inSlot(division, groups) {
  return division.slots.some((slot) => groups.includes(slotGroup(slot.slot)))
}

function slotOptions(courses) {
  const groups = new Set(courses.flatMap((course) =>
    course.compatibleDivisions.flatMap((division) => division.slots.map((slot) => slotGroup(slot.slot)))))
  const numeric = (value) => /^\d+$/.test(value)
  return [...groups].sort((a, b) => (numeric(b) - numeric(a)) || (numeric(a) ? a - b : a.localeCompare(b)))
    .map((value) => ({ value, label: numeric(value) ? `Slot ${value}` : value }))
}

function slotNames(entry) {
  return [...(entry.lectureSlots || []), ...(entry.tutorialSlots || [])]
}

function draftCourseFromCatalog({ code, title, credits, category, semester }, term, slotMap) {
  const offering = semester?.find(({ season, year }) => season === term.season && Number(year) === Number(term.year))
  const compatibleDivisions = (offering?.timetable ?? []).flatMap((section) => {
    const slots = [...new Set(slotNames(section))].map((name) => slotMap.get(name))
    if (!slots.length || slots.some((slot) => !slot)) return []
    return [{ timetableId: section.id, division: section.division, professor: section.professor, venue: section.lectureVenue, slots }]
  })
  return { code, title, credits, category, compatibleDivisions }
}

const DraftCourseSearch = ({ term, slotMap, draft, disabled, courseStatus, onAdd, onRemove, onResults }) => {
  const input = useRef(null)
  const [search, setSearch] = useState('')
  const [result, setResult] = useState(null)
  const [focused, setFocused] = useState(false)
  const query = search.trim()
  const showResults = focused && query.length >= 2
  const searching = query.length >= 2 && result?.query !== query

  useEffect(() => {
    if (query.length < 2) {
      onResults?.(null)
      return undefined
    }
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const { results } = await API.courses.list({
          params: { q: query, search_fields: 'code,title', running: true, page_size: 12 },
          signal: controller.signal,
        })
        if (!controller.signal.aborted) {
          setResult({ query, courses: results })
          onResults?.({ query, courses: results })
        }
      } catch {
        if (!controller.signal.aborted) {
          setResult({ query, error: true })
          onResults?.({ query, error: true })
        }
      }
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, onResults])

  const courses = result?.query === query ? result.courses : undefined
  let message = ''
  if (searching) message = 'Searching…'
  else if (result?.query === query && result.error) message = 'Course search failed. Try another search.'
  else if (courses?.length === 0) message = 'No running courses match.'

  return (
    <div className="rec-draft-search" role="search" aria-label="Draft courses"
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}>
      <div className="rec-draft-query">
        <Search size={15} aria-hidden="true" />
        {draft.map(({ course }) => (
          <button key={course.code} type="button" className="rec-draft-chip" disabled={disabled}
            aria-label={`Remove ${course.code} from draft`} title={`Remove ${course.code} from draft`}
            onClick={() => { input.current?.focus(); onRemove(course.code) }}>
            {course.code} <span aria-hidden="true">×</span>
          </button>
        ))}
        <input ref={input} type="search" aria-label="Course code or title" placeholder="Search courses"
          disabled={disabled} value={search} onFocus={() => setFocused(true)}
          onChange={(event) => { setFocused(true); setSearch(event.target.value) }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && showResults) {
              event.preventDefault()
              event.stopPropagation()
              setFocused(false)
            }
          }} />
      </div>
      {showResults && <div className="rec-draft-popover">
        {message && <p role="status">{message}</p>}
        {!!courses?.length && <ul className="rec-draft-results" aria-label="Course search results">
          {courses.map((record) => {
            const course = draftCourseFromCatalog(record, term, slotMap)
            const status = courseStatus(course.code)
            const availability = course.compatibleDivisions.length ? 'Add to draft' : 'No scheduled slots'
            const label = { saved: 'In timetable', draft: 'In draft' }[status] ?? availability
            return (
              <li key={course.code}>
                <span><strong>{course.code}</strong> {course.title}</span>
                <button type="button" className="rec-control" disabled={disabled || Boolean(status) || !course.compatibleDivisions.length}
                  aria-label={`${label} ${course.code}`} onClick={() => {
                    if (onAdd(course)) setSearch('')
                    input.current?.focus()
                  }}>{label}</button>
              </li>
            )
          })}
        </ul>}
      </div>}
    </div>
  )
}

const CreditRing = ({ entries, categoryFor }) => {
  const [selectedCategory, setSelectedCategory] = useState(null)
  const courses = new Map()
  entries.forEach((entry) => {
    if (entry.credits > 0 && !courses.has(entry.code)) courses.set(entry.code, entry)
  })
  const totals = new Map()
  courses.forEach((entry) => {
    const category = categoryFor(entry)
    totals.set(category, (totals.get(category) ?? 0) + entry.credits)
  })
  const distribution = [...totals].sort(([category], [other]) => category.localeCompare(other))
  const total = distribution.reduce((sum, [, credits]) => sum + credits, 0)
  const activeCategory = totals.has(selectedCategory) ? selectedCategory : null
  const displayCredits = activeCategory ? totals.get(activeCategory) : total
  const toggleCategory = (category) => setSelectedCategory((selected) => selected === category ? null : category)
  let start = 0
  const segments = distribution.map(([category, credits]) => {
    const size = (credits / total) * 100
    const gap = distribution.length > 1 ? Math.min(0.85, size / 5) : 0
    const segment = { category, credits, offset: start, length: size - gap }
    start += size
    return segment
  })

  return (
    <>
      <div className="rec-credits">
        <svg className="rec-credit-ring" viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="27" className="rec-ring-track" />
          {segments.map(({ category, credits, offset, length }) => (
            <circle key={category} cx="32" cy="32" r="27" pathLength="100" transform="rotate(-90 32 32)"
              className="rec-ring-segment" stroke={creditColor(category)} strokeDasharray={`${length} ${100 - length}`}
              strokeDashoffset={-offset} opacity={activeCategory && category !== activeCategory ? 0.28 : 1}
              onClick={() => toggleCategory(category)}>
              <title>{category} · {credits} credits</title>
            </circle>
          ))}
        </svg>
        <div className="rec-credits-label" role="status" aria-atomic="true">
          <strong>{displayCredits}</strong>
          <small>{activeCategory ?? (total === 1 ? 'Credit' : 'Credits')}</small>
        </div>
      </div>
      <ul className="rec-credit-breakdown" aria-label="Credits by category">
        {distribution.map(([category, credits]) => (
          <li key={category}>
            <button type="button" aria-pressed={category === activeCategory} onClick={() => toggleCategory(category)}>
              <i aria-hidden="true" style={{ background: creditColor(category) }} />
              <span>{category}</span>
              <strong>{credits} cr</strong>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function blocksInColumn(events) {
  const blocks = []
  let group = []
  let laneEnds = []
  let groupEnd = -1
  const flush = () => blocks.push(...group.map((event) => ({ ...event, lanes: laneEnds.length })))

  events.sort((a, b) => a.from - b.from || a.to - b.to).forEach((event) => {
    if (event.from >= groupEnd) {
      flush()
      group = []
      laneEnds = []
      groupEnd = -1
    }
    const available = laneEnds.findIndex((end) => end <= event.from)
    const lane = available < 0 ? laneEnds.length : available
    laneEnds[lane] = event.to
    groupEnd = Math.max(groupEnd, event.to)
    group.push({ ...event, lane })
  })
  flush()
  return blocks
}

const previewCourseColor = (entry, colors) => entry.draft && !entry.coreDraft
  ? mix(0.42, '#615a6e', desaturate(0.55, colors.get(entry.code) ?? '#a89bb9'))
  : '#625f69'

const PreviewGrid = ({ entries, colors, onDrop }) => {
  const all = entries.flatMap((entry) => entry.slots)
  const start = Math.floor(Math.min(480, ...all.map((s) => minuteOfDay(s.startTime))) / 60) * 60
  const end = Math.ceil(Math.max(1320, ...all.map((s) => minuteOfDay(s.endTime))) / 60) * 60
  const rows = Array.from({ length: (end - start) / 5 + 1 }, (_, index) => {
    const time = start + index * 5
    const hour = time / 60
    return {
      id: `time-${index}`,
      title: time % 60 === 0 && time < end ? `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}` : '',
    }
  })
  const events = entries.flatMap((entry) => entry.slots.map((slot) => ({
    entry, slot, column: dayColumn(slot.day),
    from: Math.floor((minuteOfDay(slot.startTime) - start) / 5),
    to: Math.ceil((minuteOfDay(slot.endTime) - start) / 5),
  })))
  const blocks = days.flatMap(({ id }) => blocksInColumn(events.filter((event) => event.column === id)))
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard access to the scrollable grid.
    <div className="rec-calendar" role="region" aria-label="Weekly schedule" tabIndex={0}
      onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
      <TimetableLayout compact columns={days.map((day) => ({ ...day, title: day.title.slice(0, 3) }))} timeRows={rows}>
        {blocks.map(({ entry, slot, column, from, to, lane, lanes }) => {
          const startTime = slot.startTime.slice(0, 5)
          const endTime = slot.endTime.slice(0, 5)
          const day = days.find(({ id }) => id === column).title
          const isTutorial = entry.tutorialSlots?.includes(slot.slot)
          const session = isTutorial ? 'Tutorial' : 'Class'
          const venue = isTutorial ? '' : entry.venue
          const manualDraft = entry.draft && !entry.coreDraft
          const color = previewCourseColor(entry, colors)

          return (
            <Tooltip key={`${entry.id}-${slot.slot}`} trigger={['hover', 'focus']} placement="top" mouseEnterDelay={0.35}
              overlayClassName="rec-event-tooltip" destroyTooltipOnHide
              title={(
                <div className="rec-event-details">
                  <strong>{entry.code}{entry.division ? ` · ${entry.division}` : ''}</strong>
                  <span>{day}, {startTime}–{endTime} · {session}{venue && ` · ${venue}`}</span>
                  {entry.professor && <span>{entry.professor}</span>}
                </div>
              )}>
              <Link to={`/courses/${encodeURIComponent(entry.code)}`}
                className={`rec-calendar-block${manualDraft ? ' rec-calendar-draft' : ''}`}
                aria-label={`${entry.draft ? 'Draft ' : ''}${entry.code}, ${day}, ${startTime} to ${endTime}. Open course details`}
                style={{ gridColumn: column, gridRow: `time-${from} / time-${to}`,
                  width: `${100 / lanes}%`, marginLeft: `${100 * lane / lanes}%`,
                  background: manualDraft ? makeGradient(color) : color, color: readableColor(color) }}>
                <strong>{entry.code}</strong>
                <span>{startTime}{venue && ` · ${venue}`}</span>
              </Link>
            </Tooltip>
          )
        })}
      </TimetableLayout>
    </div>
  )
}

const CONSENT_NOTES = { Required: 'Instructor consent required', Conditional: 'Instructor consent may be required' }

const CourseRule = ({ code, rule, label, title }) => {
  const { courses = [], instructorConsent, remarks = [] } = rule
  const consent = CONSENT_NOTES[instructorConsent]
  let summary = instructorConsent === 'Required' ? 'Instructor consent' : 'See notes'
  if (courses.length) summary = courses.join('; ')
  return (
    <Tooltip trigger={['hover', 'focus', 'click']} placement="top" overlayClassName="rec-event-tooltip" destroyTooltipOnHide
      title={(
        <div className="rec-event-details">
          <strong>{code} {title}</strong>
          {courses.map((item) => <span key={item}>{item}</span>)}
          {consent && <span>{consent}</span>}
          {remarks.map((item) => <span key={item}>{item}</span>)}
        </div>
      )}>
      <button type="button" className="rec-prereqs" aria-label={`${code} ${title}: ${[...courses, consent, ...remarks].filter(Boolean).join('. ')}`}>
        <span>{label}</span>{summary}
      </button>
    </Tooltip>
  )
}

const CourseCard = ({ course, status, disabled, slots, onPreview, onGrades }) => {
  const divisions = [...course.compatibleDivisions].sort((a, b) => weeklyMinutes(a) - weeklyMinutes(b))
  const division = (slots.length && divisions.find((item) => inSlot(item, slots))) || divisions[0]
  const scheduled = Boolean(division)
  const addLabel = { draft: 'Remove', saved: 'In timetable' }[status] ?? (scheduled ? 'Add course' : 'No scheduled slots')
  return (
    <article className={`rec-card${status ? ' rec-card-selected' : ''}`}>
      <Link
        to={coursePageUrl(course.code, course.title)}
        target="_blank" rel="noopener noreferrer"
        aria-label={`Open ${course.code}: ${course.title} in a new tab`}
        className="rec-card-main" draggable
        onDragStart={(event) => event.dataTransfer.setData('text/plain', course.code)}
      >
        <span className="rec-card-meta">
          {course.department}
          {course.category && <span className="rec-badge">{course.category}</span>}
        </span>
        <strong>{course.code}</strong>
        <span className="rec-title">{course.title}</span>
        <span className="rec-details">
          {course.credits != null && <span><img alt="" src={creditsIcon} />{course.credits} Credits</span>}
          {division?.professor && <span><img alt="" src={personIcon} />{division.professor}</span>}
          {scheduled && <span><img alt="" src={slotIcon} />{[...new Set(division.slots.map((item) => item.slot))].join(', ')}</span>}
        </span>
      </Link>
      <div className="rec-card-actions">
        <div className="rec-card-tools">
          <button type="button" className="rec-grades" onClick={() => onGrades(course.code)}>
            <img alt="" src={gradeIcon} /> Grade stats
          </button>
          {course.prerequisites && <CourseRule code={course.code} rule={course.prerequisites} label="Prereq" title="prerequisites" />}
          {course.equivalents && <CourseRule code={course.code} rule={course.equivalents} label="Equivalent course" title="equivalent courses" />}
          {!course.fromSearch && !course.prerequisites && !course.equivalents && <span className="rec-prereqs rec-prereqs-none">No prereqs listed</span>}
        </div>
        <button type="button" className={`rec-card-add${status === 'draft' ? ' rec-card-remove' : ''}`}
          disabled={status === 'saved' || disabled || (!scheduled && status !== 'draft')}
          aria-label={status === 'draft' ? `Remove ${course.code} from draft` : `Add ${course.code} to draft timetable`}
          onClick={() => onPreview(course)}>
          {!status && scheduled && '+ '}{addLabel}
        </button>
      </div>
    </article>
  )
}

const ascSort = (a, b) =>
  Math.min(...a.compatibleDivisions.map(weeklyMinutes)) - Math.min(...b.compatibleDivisions.map(weeklyMinutes))

const Recommender = () => {
  const { rollNo } = useSelector(selectUserProfile)
  const departments = useSelector(selectDepartments)
  const dispatch = useDispatch()
  const [meta, setMeta] = useState()
  const [interestsByStudent, setInterestsByStudent] = useLocalStorage('resobin.recommender.interests', {})
  const [discoveryByStudent, setDiscoveryByStudent] = useLocalStorage('resobin.recommender.discovery', {})
  const interestKey = rollNo?.trim().toLowerCase()
  const interests = interestsByStudent?.[interestKey] ?? NO_INTERESTS
  const discovery = discoveryByStudent?.[interestKey]
  const departmentMode = discovery?.mode === 'department'
  const selectedDepartments = useMemo(
    () => (departmentMode ? savedDepartments(discovery) : NO_DEPARTMENTS), [departmentMode, discovery])
  const searchInterests = departmentMode ? NO_INTERESTS : interests
  const browsingAll = selectedDepartments.includes(ALL_COURSES)
  const searchKey = JSON.stringify([rollNo, selectedDepartments, searchInterests])
  const [pendingInterests, setPendingInterests] = useState({ student: null, values: [] })
  const pendingSelection = pendingInterests.student === interestKey ? pendingInterests.values : NO_INTERESTS
  const [recommendations, setRecommendations] = useState(null)
  const groups = recommendations?.searchKey === searchKey ? recommendations.groups : NO_GROUPS
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState([])
  const [slots, setSlots] = useState([])
  const [timetableReady, setTimetableReady] = useState(false)
  const [drafts, setDrafts] = useLocalStorage('resobin.recommender.drafts', {})
  const [warning, setWarning] = useState(null)
  const reportSlotClash = useCallback((text) => {
    setWarning({ text, isClash: true })
    notification.warning({
      key: 'recommender-slot-clash',
      message: 'Slot clash',
      description: text,
      placement: 'topRight',
      top: 64,
      duration: 4,
      className: 'rec-clash-toast',
    })
  }, [])
  const [saving, setSaving] = useState(false)
  const [removal, setRemoval] = useState(null)
  const [removing, setRemoving] = useState(false)
  const [revision, setRevision] = useState(0)
  const [expanded, setExpanded] = useState({})
  const [departmentFilter, setDepartmentFilter] = useState(NO_DEPARTMENTS)
  const [tag, setTag] = useState()
  const [slotFilter, setSlotFilter] = useState(NO_SLOTS)
  const [sort, setSort] = useState('best')
  const [maxCredits, setMaxCredits] = useState('')
  const [halfOnly, setHalfOnly] = useState(false)
  const [gradeCode, setGradeCode] = useState(null)
  const [searchResults, setSearchResults] = useState(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [previewExpanded, setPreviewExpanded] = useState(false)
  const [creditAssignments, setCreditAssignments] = useLocalStorage('resobin.recommender.creditCategories', {})
  const [coreSeeded, setCoreSeeded] = useLocalStorage('resobin.recommender.coreSeeded', {})
  const assignmentKey = `${rollNo}:${meta?.semester?.season}-${meta?.semester?.year}`
  const draftKey = interestKey && meta?.semester
    ? `${interestKey}:${meta.semester.season}-${meta.semester.year}` : null
  const draft = drafts?.[draftKey] ?? EMPTY_DRAFT
  const assignments = creditAssignments?.[assignmentKey] ?? {}
  const categoryFor = (entry) => assignments[entry.code] || catalogCreditCategory(entry.category)

  const setDraft = useCallback((update) => {
    if (!draftKey) return
    setDrafts((plans) => {
      const previous = plans?.[draftKey] ?? EMPTY_DRAFT
      const next = typeof update === 'function' ? update(previous) : update
      if (next === previous) return plans
      const updated = { ...plans }
      if (next.length) updated[draftKey] = next
      else delete updated[draftKey]
      return updated
    })
  }, [draftKey, setDrafts])

  const saveInterests = (values) => {
    if (!interestKey) return
    setError('')
    setPendingInterests({ student: interestKey, values: [] })
    setInterestsByStudent({ ...interestsByStudent, [interestKey]: normalizeInterests(values) })
  }

  const updateDiscovery = (selection) => {
    setDepartmentFilter(NO_DEPARTMENTS)
    setExpanded({})
    setError('')
    setDiscoveryByStudent((previous) => ({
      ...previous,
      [interestKey]: { ...previous?.[interestKey], ...selection },
    }))
  }

  const setCreditCategory = (code, category) => {
    const updated = { ...assignments }
    if (category) updated[code] = category
    else delete updated[code]
    setCreditAssignments({ ...creditAssignments, [assignmentKey]: updated })
  }

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const settings = await API.recommender.read()
        if (active) setMeta(settings)
      } catch {
        if (active) {
          setError('Could not load recommender settings. Refresh to try again.')
          setLoading(false)
        }
      }
    }
    load()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!meta?.semester || !rollNo) return undefined
    let active = true
    let request = 0
    setTimetableReady(false)
    const load = async () => {
      const current = request + 1
      request = current
      try {
        const [entries, definitions] = await Promise.all([
          API.profile.timetable.read(meta.semester), API.timetable.slots(),
        ])
        if (!active || current !== request) return
        setSaved(entries)
        const savedCodes = new Set(entries.map(({ course }) => course))
        setDraft((items) => items.some(({ course }) => savedCodes.has(course.code))
          ? items.filter(({ course }) => !savedCodes.has(course.code)) : items)
        setSlots(definitions.filter((slot) => dayColumn(slot.day)))
        setTimetableReady(true)
      } catch {
        if (active && current === request) setWarning({ text: 'Could not load your saved timetable. Refresh to try again.' })
      }
    }
    load()
    window.addEventListener('focus', load)
    return () => {
      active = false
      window.removeEventListener('focus', load)
    }
  }, [meta, revision, rollNo, setDraft])

  useEffect(() => {
    if (!meta || !rollNo || (!selectedDepartments.length && !searchInterests.length)) {
      setRecommendations(null)
      if (meta) setLoading(false)
      return undefined
    }
    let active = true
    setLoading(true)
    setError('')
    const load = async () => {
      try {
        let found
        if (selectedDepartments.length) {
          // One section per chosen department, in the order they were picked.
          const results = await Promise.all(selectedDepartments.map((department) => (department === ALL_COURSES
            ? API.recommender.list({ rollNo, topN: ALL_COURSES_LIMIT })
            : API.recommender.list({ rollNo, department }))))
          found = results.map((result) => (result.department
            ? { interest: result.department.name, courses: result.courses }
            : { interest: 'All courses', all: true, courses: result.courses }))
        } else {
          const result = await API.recommender.list({ rollNo, interests: searchInterests })
          found = result.groups || []
        }
        if (active) setRecommendations({ searchKey, groups: found })
      } catch {
        if (active) {
          setRecommendations(null)
          setError('Could not load recommendations. Try again.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [meta, rollNo, searchInterests, selectedDepartments, searchKey, revision])

  const slotMap = useMemo(() => new Map(slots.map((slot) => [slot.slot, slot])), [slots])
  const savedEntries = useMemo(() => saved.map((entry) => ({
    ...entry, code: entry.course, venue: entry.lectureVenue,
    slots: [...new Set(slotNames(entry))].map((name) => slotMap.get(name)).filter(Boolean),
  })), [saved, slotMap])
  const allCourses = useMemo(() => groups.flatMap((group) => group.courses), [groups])
  // Courses from the search box, shaped like recommendation cards.
  const searchCourses = useMemo(() => (searchResults?.courses && meta?.semester
    ? searchResults.courses.map((record) => ({
      ...draftCourseFromCatalog(record, meta.semester, slotMap),
      department: record.department?.name,
      isHalfSemester: record.isHalfSemester,
      fromSearch: true,
    }))
    : []), [searchResults, meta, slotMap])
  const core = meta?.core
  const draftEntries = useMemo(() => draft.map(({ course, division, source }) => ({
    ...course, id: division.timetableId, slots: division.slots, venue: division.venue,
    professor: division.professor, division: division.division, draft: true,
    coreDraft: source === 'core' || (!source && core?.courses.some(({ code }) => code === course.code)),
  })), [draft, core])
  const entries = useMemo(() => [...savedEntries, ...draftEntries], [savedEntries, draftEntries])
  const courseColors = useTimetableColors(savedEntries.map(({ code }) => code), draftEntries.map(({ code }) => code))
  const orderedGroups = departmentMode ? groups : interests.map((interest) =>
    groups.find((group) => group.interest === interest) || { interest, courses: [] }
  )
  const optionList = (values) => [...new Set(values.filter(Boolean))].sort()
    .map((value) => ({ value, label: value }))

  const addPreview = useCallback((course) => {
    if (!timetableReady || saving || entries.some((entry) => entry.code === course.code)) return false
    if (saved.some((entry) => slotNames(entry).some((name) => !slotMap.has(name)))) {
      setWarning({ text: 'Some saved slots could not be verified. Refresh before adding a course.' })
      return false
    }
    const busy = entries.flatMap((entry) => entry.slots)
    // With a slot filter on, prefer divisions in the chosen slots; otherwise the least time in class.
    const division = [...course.compatibleDivisions]
      .sort((a, b) => (slotFilter.length ? inSlot(b, slotFilter) - inSlot(a, slotFilter) : 0) || weeklyMinutes(a) - weeklyMinutes(b))
      .find((candidate) => !conflicts(candidate.slots, busy))
    if (!division) {
      const clash = clashDescription(course.code, course.compatibleDivisions.flatMap((candidate) => candidate.slots), entries)
      if (clash) reportSlotClash(clash)
      else setWarning({ text: `No scheduled division could be verified for ${course.code}.` })
      return false
    }
    setWarning(null)
    setDraft((items) => [...items, { course, division, source: 'manual' }])
    return true
  }, [timetableReady, saving, entries, saved, slotMap, slotFilter, setDraft, reportSlotClash])

  const missingCore = useMemo(() => (core?.courses ?? []).filter((course) =>
    !entries.some((entry) => entry.code === course.code)), [core, entries])

  // Adds the student's core courses to the draft, in the division order the server gives
  // (their first-year division first, then least time in class), skipping any that clash.
  const addCoreCourses = useCallback(() => {
    if (!timetableReady || saving || !missingCore.length) return
    const busy = [...entries]
    const added = []
    const clashing = []
    missingCore.forEach((course) => {
      const division = course.compatibleDivisions.find((candidate) => !busy.some((entry) => conflicts(candidate.slots, entry.slots)))
      if (!division) {
        const clash = clashDescription(course.code, course.compatibleDivisions.flatMap((candidate) => candidate.slots), busy)
        if (clash) clashing.push(clash)
        return
      }
      busy.push({ code: course.code, slots: division.slots })
      added.push({ course, division, source: 'core' })
    })
    if (added.length) {
      setDraft((items) => [...items, ...added.filter(({ course }) => !items.some((item) => item.course.code === course.code))])
    }
    if (clashing.length) {
      reportSlotClash(clashing.join(' '))
    }
  }, [timetableReady, saving, missingCore, entries, setDraft, reportSlotClash])

  // Pre-add core courses once per student and semester, so removing one keeps it removed.
  useEffect(() => {
    if (!draftKey || !timetableReady || !core || coreSeeded?.[draftKey]) return
    addCoreCourses()
    setCoreSeeded((seeded) => ({ ...seeded, [draftKey]: true }))
  }, [draftKey, timetableReady, core, coreSeeded, addCoreCourses, setCoreSeeded])

  const dropCourse = useCallback((event) => {
    event.preventDefault()
    const code = event.dataTransfer.getData('text/plain')
    const course = [...searchCourses, ...allCourses].find((item) => item.code === code)
    if (course) addPreview(course)
  }, [searchCourses, allCourses, addPreview])

  const removeDraftCourse = useCallback((code) => {
    setDraft((items) => items.filter((item) => item.course.code !== code))
    setWarning(null)
  }, [setDraft])

  const togglePreview = useCallback((course) => {
    if (saving) return
    if (draft.some((item) => item.course.code === course.code)) {
      removeDraftCourse(course.code)
      return
    }
    addPreview(course)
  }, [addPreview, draft, saving, removeDraftCourse])

  const chooseDivision = (code, timetableId) => {
    const selection = draft.find((item) => item.course.code === code)
    const division = selection?.course.compatibleDivisions.find((item) => item.timetableId === timetableId)
    if (!division || saving) return
    const clash = clashDescription(`${code} ${division.division}`, division.slots, entries.filter((entry) => entry.code !== code))
    if (clash) {
      reportSlotClash(clash)
      return
    }
    setDraft((items) => items.map((item) => item.course.code === code ? { ...item, division } : item))
    setWarning(null)
  }

  const savePlan = useCallback(async () => {
    if (!draft.length || saving) return
    setSaving(true)
    setWarning(null)
    try {
      const [latest, slotDefinitions] = await Promise.all([
        API.profile.timetable.read(meta.semester), API.timetable.slots(),
      ])
      const latestSlots = new Map(slotDefinitions.filter((slot) => dayColumn(slot.day)).map((slot) => [slot.slot, slot]))
      const occupied = latest.map((entry) => ({ code: entry.course, slots: slotNames(entry).map((name) => latestSlots.get(name)) }))
      if (occupied.some((entry) => entry.slots.some((slot) => !slot))) {
        setWarning({ text: 'The saved timetable has an unverified slot. Refresh before adding courses.' })
        return
      }
      const savedCodes = new Set(latest.map((entry) => entry.course))
      const pending = draft.filter(({ course }) => !savedCodes.has(course.code))
      if (pending.length !== draft.length) {
        setDraft((items) => items.filter(({ course }) => !savedCodes.has(course.code)))
      }
      const sections = await Promise.all(pending.map(({ division }) => API.timetable.read({ id: division.timetableId })))
      const blocked = sections.some((section, index) => {
        const { course } = pending[index]
        const sectionSlots = slotNames(section).map((name) => latestSlots.get(name))
        if (section.course !== course.code || !sectionSlots.length || sectionSlots.some((slot) => !slot)) {
          setWarning({ text: `Could not verify the current slots for ${course.code}. Remove it from the draft and preview it again.` })
          return true
        }
        const clash = clashDescription(course.code, sectionSlots, occupied)
        if (clash) {
          reportSlotClash(clash)
          return true
        }
        occupied.push({ code: course.code, slots: sectionSlots })
        return false
      })
      if (blocked) return
      await pending.reduce(async (previous, { course, division }) => {
        await previous
        await API.profile.timetable.add({ id: division.timetableId })
        dispatch(updateTimetable(division.timetableId))
        setDraft((items) => items.filter((item) => item.course.code !== course.code))
      }, Promise.resolve())
    } catch {
      setWarning({ text: 'Could not save every course. The timetable has been refreshed so you can retry.' })
    } finally {
      setSaving(false)
      setRevision((value) => value + 1)
    }
  }, [draft, saving, meta, dispatch, setDraft, reportSlotClash])

  const removeSavedCourse = useCallback(async () => {
    if (!removal || removing || saving) return
    setRemoving(true)
    setWarning(null)
    try {
      await API.profile.timetable.remove({ id: removal.id })
      setSaved((items) => items.filter((item) => item.id !== removal.id))
      dispatch(getProfileAction())
      setRevision((value) => value + 1)
    } catch {
      setWarning({ text: `Could not remove ${removal.code} from your timetable. Try again.` })
    } finally {
      setRemoving(false)
      setRemoval(null)
    }
  }, [dispatch, removal, removing, saving])

  const courseStatus = useCallback((code) => {
    if (draft.some((item) => item.course.code === code)) return 'draft'
    if (savedEntries.some((entry) => entry.code === code)) return 'saved'
    return null
  }, [draft, savedEntries])

  function visibleCourses(group) {
    const matches = group.courses.filter((course) =>
      (!departmentFilter.length || departmentFilter.includes(course.department)) &&
      (!tag || tag === course.category) &&
      (!slotFilter.length || course.compatibleDivisions.some((division) => inSlot(division, slotFilter))) &&
      (!maxCredits || (course.credits != null && course.credits <= Number(maxCredits))) &&
      (!halfOnly || course.isHalfSemester)
    )
    if (sort === 'short') matches.sort(ascSort)
    if (sort === 'grade') matches.sort((a, b) => (b.grading?.avgGrade ?? -1) - (a.grading?.avgGrade ?? -1))
    return matches
  }

  const timetableWarning = warning && (
    <div className="rec-warning rec-timetable-warning">
      <span role={warning.isClash ? undefined : 'alert'}>{warning.text}</span>
      {warning.isClash && <button type="button" className="rec-warning-dismiss" aria-label="Dismiss slot clash warning"
        onClick={() => setWarning(null)}><X size="15" aria-hidden="true" /></button>}
    </div>
  )
  const draftCourseSearch = (onResults) => meta?.semester && (
    <DraftCourseSearch term={meta.semester} slotMap={slotMap} draft={draft} onResults={onResults}
      disabled={!timetableReady || saving} courseStatus={courseStatus} onAdd={addPreview} onRemove={removeDraftCourse} />
  )
  return (
    <ThemeProvider theme={themes.dark}>
      <PageContainer disable={['aside', 'footer']}>
        <Helmet><title>Course Recommender - ResoBin</title></Helmet>
        <main className="recommender">
          <header className="rec-hero">
            <div className="rec-hero-copy">
              <div><h1>Plan your next sem</h1><p>Let’s build your best semester yet</p></div>
              <button className="rec-help" type="button" onClick={() => setHelpOpen(true)}>How it works</button>
            </div>
          </header>
          <div className="rec-content">
            <section id="recommender-courses" aria-label="Recommended courses">
              {meta && rollNo && (
                <section className="rec-interest-prompt" aria-labelledby="rec-interest-heading">
                  <div className="rec-discovery-header">
                    <h2 id="rec-interest-heading">Find courses by interest or department</h2>
                    <div className="rec-discovery-modes" role="group" aria-label="Recommendation mode">
                      <button type="button" className="rec-control" aria-pressed={!departmentMode}
                        onClick={() => updateDiscovery({ mode: 'interest' })}>By interest</button>
                      <button type="button" className="rec-control" aria-pressed={departmentMode}
                        onClick={() => updateDiscovery({ mode: 'department' })}>By department</button>
                    </div>
                  </div>
                  {departmentMode ? (
                    <Select {...toolbarSelect} className="rec-select rec-interest-picker rec-department-picker"
                      mode="multiple" maxTagCount="responsive" allowClear
                      aria-label="Choose departments" placeholder="Choose one or more departments" showSearch
                      optionFilterProp="label" value={selectedDepartments}
                      notFoundContent="No departments available"
                      options={[{ value: ALL_COURSES, label: 'All courses' },
                        ...departments.map(({ slug, name }) => ({ value: slug, label: name }))]}
                      onChange={(values) => {
                        // "All courses" already covers every department, so it replaces them and they replace it.
                        const added = values.find((value) => !selectedDepartments.includes(value))
                        const departmentsChosen = added === ALL_COURSES ? [ALL_COURSES] : values.filter((value) => value !== ALL_COURSES)
                        updateDiscovery({ departments: departmentsChosen, department: undefined })
                      }} />
                  ) : !interests.length && (
                    <>
                      <p>Choose topics from the list or type your own and press Enter.</p>
                      <div className="rec-interest-actions">
                        <Select {...topicSelect} className="rec-select rec-topic-select rec-interest-picker" placement="topLeft"
                          aria-label="Choose your interests" placeholder="Choose or type interests"
                          options={optionList(meta.interests || [])} value={pendingSelection}
                          onChange={(values) => setPendingInterests({ student: interestKey, values: normalizeInterests(values) })} />
                        <button type="button" className="rec-control rec-show-recommendations" disabled={!pendingSelection.length}
                          onClick={() => saveInterests(pendingSelection)}>Show recommendations</button>
                      </div>
                    </>
                  )}
                </section>
              )}
              <div className="rec-toolbar">
                <button type="button" className="rec-control" onClick={() => setFilterOpen(true)}>
                  <img src={filterIcon} alt="" /> Filter{(maxCredits || halfOnly || slotFilter.length > 0) && ' •'}
                </button>
                <Select {...toolbarSelect} className="rec-select" aria-label="Course tag"
                  placeholder="course tag" allowClear value={tag} onClear={() => setTag(undefined)}
                  onSelect={(value) => setTag(value === tag ? undefined : value)}
                  options={optionList(allCourses.map((course) => course.category))} />
                {(!departmentMode || browsingAll) && <Select {...toolbarSelect} {...compactTags} className="rec-select" aria-label="Departments"
                  mode="multiple" placeholder="department" allowClear value={departmentFilter}
                  onChange={(values) => setDepartmentFilter(values.length ? values : NO_DEPARTMENTS)}
                  options={optionList(allCourses.map((course) => course.department))} />}
                {!departmentMode && interests.length > 0 && <Select {...topicSelect} className="rec-select rec-topic-select rec-interests"
                  allowClear aria-label="Interests" placeholder="Interests"
                  options={optionList(meta?.interests || [])} value={interests} onChange={saveInterests} />}
                <div className="rec-toolbar-priority">
                  <Select {...toolbarSelect} className="rec-select" aria-label="Sort courses"
                    value={sort} onChange={setSort} options={[
                      { value: 'best', label: 'Sort by: Best Match' },
                      { value: 'grade', label: 'Highest average grade' },
                      { value: 'short', label: 'Least time in class' },
                    ]} />
                  <a className="rec-control rec-draft-link" href="#recommender-preview">draft timetable</a>
                </div>
              </div>
              {searchResults && (
                <section className="rec-group rec-search-results" aria-live="polite">
                  <div className="rec-group-heading">
                    <h2>Search results for ‘{searchResults.query}’</h2>
                  </div>
                  {searchResults.error && <p>Course search failed. Try another search.</p>}
                  {!searchResults.error && !searchCourses.length && <p>No running courses match.</p>}
                  <div className="rec-cards">
                    {searchCourses.map((course) => (
                      <CourseCard key={course.code} course={course} onPreview={togglePreview} onGrades={setGradeCode}
                        disabled={saving || !timetableReady} slots={slotFilter}
                        status={courseStatus(course.code)} />
                    ))}
                  </div>
                </section>
              )}
              {loading && <LoaderAnimation />}
              {error && <p className="rec-warning" role="alert">{error}</p>}
              {!loading && !error && orderedGroups.map((group) => {
                const matches = visibleCourses(group)
                const open = Boolean(expanded[group.interest])
                const shown = open ? matches : matches.slice(0, COLLAPSED_CARDS)
                return (
                  <section className="rec-group" key={group.interest}>
                    <div className="rec-group-heading">
                      <h2>{(group.all && 'All running courses, by average grade')
                        || (departmentMode ? `Courses offered by ${group.interest}` : `Aligned with your interests in ‘${group.interest}’:`)}</h2>
                      {matches.length > COLLAPSED_CARDS && (
                        <button type="button" aria-expanded={open} onClick={() => setExpanded({ ...expanded, [group.interest]: !open })}>
                          {open ? 'Show less' : `See all (${matches.length})`} <img src={nextIcon} alt="" />
                        </button>
                      )}
                    </div>
                    {matches.length === 0 && <p>{group.courses.length ? 'No courses match these filters.' : 'No running courses fit your timetable.'}</p>}
                    <div className="rec-cards">
                      {shown.map((course) => (
                        <CourseCard key={course.code} course={course} onPreview={togglePreview} onGrades={setGradeCode}
                          disabled={saving || !timetableReady} slots={slotFilter}
                          status={courseStatus(course.code)} />
                      ))}
                    </div>
                  </section>
                )
              })}
            </section>
            <aside className="rec-preview" id="recommender-preview" aria-label="Timetable preview">
              <a className="rec-control rec-mobile-back" href="#recommender-courses">
                <ChevronLeft size="14" aria-hidden="true" /> Back to courses
              </a>
              <div className="rec-preview-header">
                {draftCourseSearch(setSearchResults)}
                <div className="rec-preview-tools">
                  <button type="button" className="rec-control rec-expand" aria-haspopup="dialog" onClick={() => setPreviewExpanded(true)}>
                    <ArrowsExpand size="13" aria-hidden="true" /> Expand timetable
                  </button>
                  {meta?.semester && (
                    <Link className="rec-open-timetable" to="/timetable/week" aria-label="Open current semester in Timetable" title="Open in Timetable">
                      <ExternalLink size="16" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>
              {entries.length > 0 && <div className="rec-preview-summary">
                <CreditRing entries={entries} categoryFor={categoryFor} />
                <ul className="rec-planned" aria-label="Planned courses">
                  {entries.map((entry) => {
                    const options = entry.draft ? entry.compatibleDivisions : []
                    const catalogCategory = catalogCreditCategory(entry.category)
                    return (
                      <li key={entry.id}>
                        <span className="rec-planned-course">
                          <i aria-hidden="true" style={{ background: creditColor(categoryFor(entry)) }} />
                          <strong>{entry.code}</strong>
                          <small className="rec-planned-credits">{entry.credits == null ? 'Credits unavailable' : `${entry.credits} cr`}</small>
                          {entry.division && entry.division !== 'Core' && <small>{entry.division}</small>}
                          {entry.draft && <small className="rec-draft-tag">{entry.coreDraft ? 'Core draft' : 'Draft'}</small>}
                        </span>
                        <select className="rec-credit-category" aria-label={`Planning category for ${entry.code}${entry.division ? ` ${entry.division}` : ''}`}
                          title="Credit category for this plan" value={assignments[entry.code] || ''}
                          style={{ '--rec-category-color': creditColor(categoryFor(entry)) }}
                          onChange={(event) => setCreditCategory(entry.code, event.target.value)}>
                          <option value="">{catalogCategory}</option>
                          {Object.keys(creditColors).filter((category) => category !== catalogCategory || assignments[entry.code] === category)
                            .map((category) => <option key={category}>{category}</option>)}
                        </select>
                        {options.length > 1 && (
                          <select className="rec-plan-division"
                            aria-label={`Division for ${entry.code}`} value={entry.id} disabled={saving}
                            onChange={(event) => chooseDivision(entry.code, Number(event.target.value))}>
                            {options.map((option) => (
                              <option key={option.timetableId} value={option.timetableId}>{option.division}</option>
                            ))}
                          </select>
                        )}
                        <button type="button" disabled={saving || removing}
                          aria-label={entry.draft ? `Remove ${entry.code} from draft` : `Remove ${entry.code} (${entry.division}) from timetable`}
                          title={entry.draft ? 'Remove from draft' : `Remove ${entry.division} from saved timetable`}
                          onClick={() => {
                            if (entry.draft) {
                              removeDraftCourse(entry.code)
                            } else {
                              setRemoval(entry)
                            }
                          }}>
                          <img src={removeIcon} alt="" />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>}
              {core && (core.courses.length > 0 || core.notOffered.length > 0) && (
                <div className="rec-core">
                  <span>Semester {core.semesterNumber} core courses</span>
                  {missingCore.length > 0 && (
                    <button type="button" className="rec-control" disabled={saving || !timetableReady} onClick={addCoreCourses}>
                      + Add core courses ({missingCore.length})
                    </button>
                  )}
                  {core.notOffered.length > 0 && (
                    <small>Not running this semester: {core.notOffered.map(({ code }) => code).join(', ')}</small>
                  )}
                  <p className="rec-core-disclaimer" role="note">Core courses taken from department websites. Add/drop courses if yours differ</p>
                </div>
              )}
              {!previewExpanded && timetableWarning}
              <PreviewGrid entries={entries} colors={courseColors} onDrop={dropCourse} />
              <div className="rec-preview-actions">
                <button type="button" disabled={saving || !draft.length} onClick={() => { setDraft([]); setWarning(null) }}>Cancel</button>
                <button className="rec-add" type="button" disabled={saving || removing || !draft.length || !timetableReady} onClick={savePlan}>
                  <img src={addIcon} alt="" />{saving ? 'Saving…' : 'Add to plan'}
                </button>
              </div>
            </aside>
          </div>
          <p className="rec-footer">Preview a course to see how it would fit into your timetable.</p>
        </main>
        <Modal title="Timetable preview" visible={previewExpanded} onCancel={() => setPreviewExpanded(false)}
          centered destroyOnClose footer={null} width="min(68rem, calc(100vw - 1.5rem))"
          wrapClassName="rec-dialog rec-zoom"
          maskStyle={{ backgroundColor: 'rgb(13 10 22 / 70%)' }}>
          {meta?.semester && <div className="rec-preview-header">{draftCourseSearch()}</div>}
          {previewExpanded && timetableWarning}
          <PreviewGrid entries={entries} colors={courseColors} onDrop={dropCourse} />
        </Modal>
        <Modal title="Remove saved course?" visible={Boolean(removal)} wrapClassName="rec-dialog" centered
          onOk={removeSavedCourse} okText="Remove" okButtonProps={{ danger: true }} confirmLoading={removing}
          onCancel={() => { if (!removing) setRemoval(null) }} cancelButtonProps={{ disabled: removing }}>
          {removal && <p>Remove {removal.code} ({removal.division}) from your saved timetable?</p>}
        </Modal>
        <Modal title="How it works" visible={helpOpen} onCancel={() => setHelpOpen(false)} footer={null} wrapClassName="rec-dialog" centered>
          <p>Choose interests to see the top courses in each category, or pick a department to browse its courses by historical grades. Press Add course or drag a course into the timetable to preview a compatible division. Your compulsory core courses for this semester, based on your department, degree and year, are added to the draft for you. Add to plan saves your draft to your ResoBin timetable.</p>
          <p>Check prerequisites and courses you have already completed before registering.</p>
        </Modal>
        <Modal title="Filters" visible={filterOpen} onCancel={() => setFilterOpen(false)} footer={null} wrapClassName="rec-dialog" centered>
          <div className="rec-filter-fields">
            <label className="rec-credit-field" htmlFor="rec-filter-credits">
              Maximum credits
              <input id="rec-filter-credits" type="text" inputMode="numeric" pattern="[0-9]*"
                placeholder="No limit" value={maxCredits} onChange={(event) => {
                  const { value } = event.target
                  if (/^\d*$/.test(value)) setMaxCredits(value)
                }} />
            </label>
            <label className="rec-half-filter" htmlFor="rec-filter-half">
              <input id="rec-filter-half" type="checkbox" checked={halfOnly} onChange={(event) => setHalfOnly(event.target.checked)} />
              Half-semester courses only
            </label>
            <div className="rec-slot-field">
              <span id="rec-filter-slot-label">Slots</span>
              <Select {...toolbarSelect} id="rec-filter-slot" className="rec-select" mode="multiple"
                aria-labelledby="rec-filter-slot-label" placeholder="Any slot" allowClear
                value={slotFilter} onChange={(values) => setSlotFilter(values.length ? values : NO_SLOTS)}
                options={slotOptions(allCourses)} />
            </div>
          </div>
        </Modal>
        <Modal title={`${gradeCode || ''} grade stats`} visible={Boolean(gradeCode)} onCancel={() => setGradeCode(null)}
          footer={null} width={860} wrapClassName="rec-dialog" centered destroyOnClose>
          {gradeCode && <CourseGradingContainer courseCode={gradeCode} showHeading={false} defaultTerm={DEFAULT_GRADE_TERM} />}
        </Modal>
      </PageContainer>
    </ThemeProvider>
  )
}

export default Recommender
