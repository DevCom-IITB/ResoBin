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

const CourseGradingContainer = ({ courseCode, showHeading = true } = {}) => {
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
      const label = previousAutumn ? `Autumn ${gradingYear}` : `Spring ${currentYear}`
      const rows = Array.isArray(stats.value) ? stats.value : []
      const record = rows.find((row) =>
        Number(row.year) === gradingYear && Number(row.semester) === semester
      )
      setResult({
        code,
        label,
        divisions: displayableGrades(record?.gradingData),
        error: stats.status === 'rejected' ? 'Could not load grading data.' : null,
      })
    }
    fetchData()
    return () => { active = false }
  }, [code])

  if (!result || result.code !== code) return <LoaderAnimation />

  const { label, divisions, error } = result

  return (
    <>
      {showHeading && <Header><h2>Course Grading</h2></Header>}
      {label && <TermLabel>{label}</TermLabel>}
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
