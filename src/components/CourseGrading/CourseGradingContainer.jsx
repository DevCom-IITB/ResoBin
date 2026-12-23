import { Select } from 'antd'
import { rgba } from 'polished'
import React, { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import styled, { useTheme } from 'styled-components/macro'

import { LoaderAnimation } from 'components/shared'
import { API } from 'config/api'

const FIRST_GRADING_YEAR = 2021
const SEMESTERS = [1, 2]
const GRADE_ORDER = ['AP', 'AA', 'AB', 'BB', 'BC', 'CC', 'CD', 'DD', 'FF', 'FR', 'II']

function displayableGrades(gradingData) {
  return Object.entries(gradingData || {}).flatMap(([division, grades]) => {
    const chartData = Object.entries(grades || {})
      .map(([grade, count]) => ({ grade: grade.trim().toUpperCase(), value: Number(count) }))
      .filter(({ grade, value }) => grade !== 'TOTAL' && Number.isFinite(value) && value >= 0)
      .sort((a, b) => GRADE_ORDER.indexOf(a.grade) - GRADE_ORDER.indexOf(b.grade))
    if (!chartData.some(({ value }) => value > 0)) return []

    const total = Number(grades.Total ?? grades.total)
    return [{ division, chartData, total: total || chartData.reduce((sum, { value }) => sum + value, 0) }]
  })
}

const CourseGradingContainer = ({ courseCode, showHeading = true, rankingYear, rankingSemester } = {}) => {
  const { code: routeCode } = useParams()
  const theme = useTheme()
  const code = courseCode || routeCode
  const calendarYear = new Date().getFullYear()
  const [gradingData, setGradingData] = useState([])
  const [latestTerm, setLatestTerm] = useState(null)
  const [selectedTerm, setSelectedTerm] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    if (!code) return undefined
    let active = true
    const fetchData = async () => {
      setLoading(true)
      const [stats, current] = await Promise.allSettled([
        API.gradingStats.list({ code }), API.semesters.current(),
      ])
      if (!active) return

      const rows = Array.isArray(stats.value) ? stats.value : []
      const recorded = rows.map(({ year, semester, gradingData: data }) => ({
        year: Number(year), semester: Number(semester), divisions: displayableGrades(data),
      })).filter(({ year, semester }) => Number.isInteger(year) && SEMESTERS.includes(semester))
        .sort((a, b) => b.year - a.year || b.semester - a.semester)
      const currentYear = Number(current.value?.year)
      // ASC labels both terms by the year in which the academic year starts.
      const lastCompleted = currentYear && ['spring', 'autumn'].includes(current.value?.season)
        ? { year: currentYear - 1, semester: current.value.season === 'spring' ? 1 : 2 }
        : recorded.find(({ year, divisions }) => year <= calendarYear && divisions.length)
          ?? { year: calendarYear - 1, semester: 2 }
      const terms = recorded.filter(({ year, semester }) =>
        year < lastCompleted.year || (year === lastCompleted.year && semester <= lastCompleted.semester)
      )
      const ranked = terms.find(({ year, semester, divisions }) =>
        year === rankingYear && semester === rankingSemester && divisions.length
      )
      setLatestTerm(lastCompleted)
      setGradingData(terms)
      setSelectedTerm(ranked ?? terms.find(({ divisions }) => divisions.length) ?? lastCompleted)
      setLoadError(stats.status === 'rejected')
      setLoading(false)
    }
    fetchData()
    return () => { active = false }
  }, [calendarYear, code, rankingSemester, rankingYear])

  if (loading || !selectedTerm || !latestTerm) return <LoaderAnimation />

  const { year: selectedYear, semester: selectedSemester } = selectedTerm
  const recordedYears = gradingData.map(({ year }) => year)
  const firstYear = Math.min(FIRST_GRADING_YEAR, ...recordedYears)
  const yearOptions = Array.from({ length: latestTerm.year - firstYear + 1 }, (_, index) => latestTerm.year - index)
  const semesterOptions = selectedYear === latestTerm.year ? SEMESTERS.slice(0, latestTerm.semester) : SEMESTERS
  const selected = gradingData.find(({ year, semester }) => year === selectedYear && semester === selectedSemester)
  const latestAvailable = gradingData.find(({ divisions }) => divisions.length)

  return (
    <>
      {showHeading && <Header><h2>Course Grading</h2></Header>}
      <FiltersContainer>
        <Select
          value={selectedYear}
          onChange={(year) => setSelectedTerm({
            year, semester: year === latestTerm.year ? Math.min(selectedSemester, latestTerm.semester) : selectedSemester,
          })}
          options={yearOptions.map((year) => ({ value: year, label: year }))}
          aria-label="Grading year"
          getPopupContainer={(trigger) => trigger.parentElement}
          style={{ minWidth: 120 }}
        />
        <Select
          value={selectedSemester}
          onChange={(semester) => setSelectedTerm({ year: selectedYear, semester })}
          options={semesterOptions.map((semester) => ({ value: semester, label: `Semester ${semester}` }))}
          aria-label="Grading semester"
          getPopupContainer={(trigger) => trigger.parentElement}
          style={{ minWidth: 150 }}
        />
      </FiltersContainer>
      <ChartsWrapper>
        {selected?.divisions.length ? selected.divisions.map(({ division, chartData, total }) => (
          <Container key={[selectedYear, selectedSemester, division].join('-')}>
            <h3>{division.charAt(0).toUpperCase() + division.slice(1)} · {total} students</h3>
            <ResponsiveContainer width="100%" height={244}>
              <BarChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                <CartesianGrid vertical={false} stroke={rgba(theme.textColor, 0.18)} />
                <XAxis dataKey="grade" tick={{ fill: theme.textColor, fontSize: 12 }} tickLine={false} />
                <YAxis width={40} tick={{ fill: theme.textColor, fontSize: 12 }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(value) => [value, 'Students']} cursor={{ fill: rgba(theme.primary, 0.1) }}
                  contentStyle={{ background: theme.secondary, borderColor: rgba(theme.textColor, 0.2), borderRadius: '0.65rem', color: theme.textColor }}
                  itemStyle={{ color: theme.textColor }} />
                <Bar dataKey="value" fill={theme.primary} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </Container>
        )) : (
          <NoDataMessage>
            {loadError ? <p>Could not load grading data.</p> : (
              <p>No grading data recorded for {selectedYear}, Semester {selectedSemester}.</p>
            )}
            {latestAvailable && (
              <button type="button" onClick={() => setSelectedTerm(latestAvailable)}>
                View latest available · {latestAvailable.year}, Semester {latestAvailable.semester}
              </button>
            )}
          </NoDataMessage>
        )}
      </ChartsWrapper>
    </>
  )
}

export default CourseGradingContainer

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: start;
  margin: 1rem 0;
`

const FiltersContainer = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  margin-bottom: 1rem;

  .ant-select .ant-select-selector, .ant-select-dropdown {
    border: 1px solid ${({ theme }) => rgba(theme.textColor, 0.22)} !important;
    border-radius: 0.65rem !important;
    background: ${({ theme }) => theme.secondary} !important;
    color: ${({ theme }) => theme.textColor};
  }

  .ant-select-arrow, .ant-select-item { color: ${({ theme }) => theme.textColor}; }
  .ant-select-item-option-active, .ant-select-item-option-selected {
    background: ${({ theme }) => rgba(theme.primary, 0.2)};
    color: ${({ theme }) => theme.textColor};
  }
`

const ChartsWrapper = styled.div`
  max-height: 65vh;
  overflow-y: auto;
  overscroll-behavior: contain;
`

const Container = styled.div`
  margin-bottom: 0.65rem;
  padding: 0.8rem 0.75rem 0.35rem;
  color: ${({ theme }) => theme.textColor};
  background: ${({ theme }) => theme.secondary};
  border: 1px solid ${({ theme }) => rgba(theme.textColor, 0.15)};
  border-radius: 0.8rem;
  h3 { margin: 0 0 0.35rem; font-size: 0.95rem; }
`

const NoDataMessage = styled.div`
  padding: 2rem;
  text-align: center;
  color: ${({ theme }) => theme.textColor};
  background: ${({ theme }) => theme.secondary};
  border-radius: ${({ theme }) => theme.borderRadius};

  p {
    margin: 0;
    font-size: 1.1rem;
  }

  button {
    margin-top: 0.75rem;
    padding: 0.4rem 0.75rem;
    border: 1px solid currentColor;
    border-radius: 0.55rem;
    background: transparent;
    color: ${({ theme }) => theme.textColor};
    cursor: pointer;
  }
`
