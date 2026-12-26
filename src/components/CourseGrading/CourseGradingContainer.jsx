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

const GRADE_ORDER = ['AP', 'AA', 'AB', 'BB', 'BC', 'CC', 'CD', 'DD', 'FF', 'FR', 'II']

function termLabel(year, semester) {
  return semester === 1 ? `Autumn ${year}` : `Spring ${year + 1}`
}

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

// defaultTerm: optional "year/semester" (e.g. "2024/2" for Spring 2025) to select first when it has data.
const CourseGradingContainer = ({ courseCode, showHeading = true, defaultTerm } = {}) => {
  const { code: routeCode } = useParams()
  const theme = useTheme()
  const code = courseCode || routeCode
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!code) return undefined
    let active = true
    const fetchData = async () => {
      const [stats, current] = await Promise.allSettled([
        API.gradingStats.list({ code }), API.semesters.current(),
      ])
      if (!active) return

      const currentYear = Number(current.value?.year)
      const currentSeason = current.value?.season
      if (!Number.isInteger(currentYear) || !['spring', 'autumn'].includes(currentSeason)) {
        setResult({ code, error: 'Could not determine the previous semester.' })
        return
      }

      // The previous term's ASC year is one less than the active term's calendar year.
      const previousAutumn = currentSeason === 'spring'
      const gradingYear = currentYear - 1
      const semester = previousAutumn ? 1 : 2
      const rows = Array.isArray(stats.value) ? stats.value : []
      const record = rows.find((row) =>
        Number(row.year) === gradingYear && Number(row.semester) === semester
      )
      const previous = {
        value: `${gradingYear}/${semester}`,
        label: termLabel(gradingYear, semester),
        divisions: displayableGrades(record?.gradingData),
      }
      const older = rows.map((row) => ({
        year: Number(row.year),
        semester: Number(row.semester),
        data: row.gradingData,
      })).filter((term) => Number.isInteger(term.year) && [1, 2].includes(term.semester) && (
        term.year < gradingYear || (term.year === gradingYear && term.semester < semester)
      )).sort((a, b) => b.year - a.year || b.semester - a.semester)
        .map((term) => ({
          value: `${term.year}/${term.semester}`,
          label: termLabel(term.year, term.semester),
          divisions: displayableGrades(term.data),
        }))
        .filter((term) => term.divisions.length)

      const terms = [previous, ...older]
      const preferred = defaultTerm && terms.find((term) => term.value === defaultTerm && term.divisions.length)
      setResult({
        code,
        terms,
        selected: preferred || terms.find((term) => term.divisions.length) || previous,
        error: stats.status === 'rejected' ? 'Could not load grading data.' : null,
      })
    }
    fetchData()
    return () => { active = false }
  }, [code, defaultTerm])

  if (!result || result.code !== code) return <LoaderAnimation />

  const { terms, selected, error } = result
  const { label, divisions } = selected ?? {}

  return (
    <>
      {showHeading && <Header><h2>Course Grading</h2></Header>}
      {terms?.length > 1 ? (
        <TermPicker>
          <Select
            aria-label="Grading semester"
            value={selected.value}
            options={terms.map(({ value, label: name }) => ({ value, label: name }))}
            onChange={(value) => setResult({ ...result, selected: terms.find((term) => term.value === value) })}
            dropdownMatchSelectWidth={false}
            getPopupContainer={(trigger) => trigger.parentElement}
          />
        </TermPicker>
      ) : label && <TermLabel>{label}</TermLabel>}
      <ChartsWrapper>
        {divisions?.length ? divisions.map(({ division, chartData, total }) => (
          <Container key={division}>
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
            <p>{error || `No grading data recorded for ${label}.`}</p>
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

const TermLabel = styled.p`
  margin: 0 0 0.75rem;
  font-weight: 600;
`

const TermPicker = styled.div`
  margin-bottom: 0.75rem;

  .ant-select { width: min(100%, 12rem); }
  .ant-select .ant-select-selector, .ant-select-dropdown {
    border: 1px solid ${({ theme }) => rgba(theme.textColor, 0.22)} !important;
    border-radius: 0.65rem !important;
    background: ${({ theme }) => theme.secondary} !important;
    color: ${({ theme }) => theme.textColor};
  }
  .ant-select-arrow, .ant-select-item { color: ${({ theme }) => theme.textColor}; }
  .ant-select-item-option { border-radius: 0.45rem; }
  .ant-select-item-option-content { white-space: normal; }
  .ant-select-item-option-active, .ant-select-item-option-selected {
    background: ${({ theme }) => rgba(theme.primary, 0.2)};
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
`
