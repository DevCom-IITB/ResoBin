import { rgba } from 'polished'
import styled from 'styled-components/macro'

import { cols, rows } from 'data/timetable'

const ColHeader = ({ id, title, compact }) => (
  <ColContainer id={compact ? undefined : id} $track={id} data-timetable-column>{title}</ColContainer>
)

const RowHeader = ({ id, title, compact }) => (
  <RowContainer id={compact ? undefined : id} $track={id} data-timetable-time>{title}</RowContainer>
)

const TimetableLayout = ({ children, columns = cols, timeRows = rows, compact = false }) => {
  return (
    <div id={compact ? undefined : 'timetable-layout-wrapper'} data-timetable-layout>
      <Container $columns={columns} $rows={timeRows} $compact={compact}>
        {columns.map(({ id, title }) => (
          <ColHeader key={id} id={id} title={title} compact={compact} />
        ))}

        {timeRows.map(
          ({ id, title }, index) =>
            (compact ? Boolean(title) : index % 2 === 0) && <RowHeader key={id} id={id} title={title} compact={compact} />
        )}

        {columns.map((col) =>
          timeRows.filter((row) => !compact || row.title).map((row) => (
            <TimetableFillerItem key={row.id} row={row} col={col} $compact={compact} />
          ))
        )}

        {children}
      </Container>
    </div>
  )
}

export default TimetableLayout

const Container = styled.div`
  display: grid;
  grid-template-rows:
    [tracks] 2rem
    ${({ $rows, $compact }) => $rows.map(({ id }) => `[${id}] ${$compact ? 'var(--timetable-slot-height, 3px)' : '1fr'}`).join(' ')};
  grid-template-columns:
    [times] 2.5rem
    ${({ $columns, $compact }) => $columns.map(({ id }) => `[${id}] ${$compact ? 'minmax(0, 1fr)' : '1fr'}`).join(' ')};
  margin-bottom: 1rem;
  padding: 0.75rem;
  overflow-x: scroll;
  z-index:1;
  background: ${({ theme }) => theme.secondary};
  border-radius: ${({ theme }) => theme.borderRadius};

  > div {
    box-shadow: inset -1px -1px 0 ${({ theme }) => rgba(theme.primary, 0.1)};
  }

  ${({ $compact }) => $compact && `
    margin: 0;
    padding: 0;
    overflow: hidden;
    background: transparent;
    border-radius: 0;

    > div { box-shadow: inset 0 0 0 0.5px #4b455c; }
    > span { padding: 0; background: transparent; color: #c4bacf; font-size: 0.625rem; }
    > [data-timetable-time] { right: 0.25rem; }
    > [data-timetable-column] { box-shadow: inset 0 0 0 0.5px #4b455c; }
  `}
`

const ColContainer = styled.span`
  display: flex;
  grid-row: tracks;
  grid-column: ${({ $track }) => $track};
  align-items: center;
  justify-content: center;
  padding: 0 1rem;
  color: ${({ theme }) => theme.textColor};
  font-weight: 500;
  font-size: 0.75rem;
  text-transform: uppercase;
  background: ${({ theme }) => theme.secondary};
`

const RowContainer = styled.span`
  position: relative;
  top: -0.4rem;
  right: 0.75rem;
  display: flex;
  grid-row: ${({ $track }) => $track};
  grid-column: times;
  justify-content: flex-end;
  color: ${({ theme }) => theme.textColor};
  font-size: 0.5rem;
  font-family: Roboto, monospace;
`

const TimetableFillerItem = styled.div`
  grid-row: ${({ row, $compact }) => $compact ? `${row.id} / span 12` : row.id};
  grid-column: ${({ col }) => col.id};
  min-height: ${({ $compact }) => $compact ? '0' : '1.5rem'};
`
