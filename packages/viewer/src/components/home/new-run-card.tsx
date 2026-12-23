import { Button, Card, Checkbox, ComboBox, Description, Input, Label, ListBox, Select, TextField } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import type { Launch } from '#viewer/shared/actions.ts'
import {
  actionsQuery,
  resumeRun,
  type Sent,
  startRun,
  TRACKER_ISSUES_STALE_MS,
  trackerIssuesQuery,
} from '#viewer/src/api.ts'
import { Dialog } from '#viewer/src/components/dialog.tsx'
import { type Refused, useLaunches } from '#viewer/src/run/launch.tsx'
import { RefusalAlert } from './launch.tsx'

const LOST = 'Ses branches, records compris, sont remises à la base : le travail déjà fait est perdu.'

const FEATURE_PLACEHOLDER = 'slug ou clé du tracker'

const searchable = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function TrackerIssuesField({ feature, onChange }: { feature: string; onChange: (feature: string) => void }) {
  const { data, isError, isFetching, dataUpdatedAt, errorUpdatedAt, refetch } = useQuery(trackerIssuesQuery)
  const issues = data?.issues ?? []
  const byKey = new Map(issues.map((issue) => [issue.key, issue]))
  const matches = (key: string, typed: string) => {
    const issue = byKey.get(key)
    return (
      issue !== undefined &&
      searchable([issue.key, issue.title, issue.status ?? ''].join(' ')).includes(searchable(typed))
    )
  }
  const refreshed = () => {
    if (!isFetching && Date.now() - Math.max(dataUpdatedAt, errorUpdatedAt) > TRACKER_ISSUES_STALE_MS) {
      void refetch({ cancelRefetch: false })
    }
  }
  const note = isError
    ? 'Liste des tickets indisponible'
    : data?.partial === true
      ? 'Liste partielle : saisissez la clé d’un ticket absent'
      : undefined

  return (
    <ComboBox
      allowsCustomValue
      className="w-72 max-w-full"
      defaultFilter={matches}
      inputValue={feature}
      isRequired
      onInputChange={onChange}
      onOpenChange={(open) => open && refreshed()}
      onSelectionChange={(key) => key !== null && onChange(String(key))}
    >
      <Label>Feature</Label>
      <ComboBox.InputGroup>
        <Input onFocus={refreshed} placeholder={FEATURE_PLACEHOLDER} />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      {note !== undefined && <Description>{note}</Description>}
      <ComboBox.Popover>
        <ListBox items={issues}>
          {(issue) => (
            <ListBox.Item id={issue.key} textValue={issue.key}>
              <div className="flex min-w-0 flex-col">
                <span className="flex min-w-0 gap-2">
                  <span className="font-mono">{issue.key}</span>
                  <span className="truncate">{issue.title}</span>
                </span>
                {issue.status !== undefined && <span className="text-muted text-xs">{issue.status}</span>}
              </div>
            </ListBox.Item>
          )}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  )
}

interface Asked {
  feature: string
  pipeline: string | undefined
}

interface Refusal extends Asked {
  id: string
  refused: Refused
}

export function NewRunCard() {
  const { data: actions } = useQuery(actionsQuery)
  const { launch } = useLaunches()
  const [feature, setFeature] = useState('')
  const [pipeline, setPipeline] = useState<string>()
  const [fresh, setFresh] = useState(false)
  const [confirming, setConfirming] = useState<{ asked: Asked; open: boolean }>()
  const [refusals, setRefusals] = useState<Refusal[]>([])
  const recorded = refusals.find((one) => one.refused.why === 'recorded')
  const [lastRecorded, setLastRecorded] = useState<Refusal>()
  if (recorded !== undefined && recorded !== lastRecorded) {
    setLastRecorded(recorded)
  }
  if (actions === undefined) {
    return null
  }
  const chosen = pipeline ?? actions.defaultPipeline
  const settle = (id: string) => setRefusals((all) => all.filter((one) => one.id !== id))
  const act = async (
    asked: Asked,
    {
      command,
      send,
    }: { command: Launch['command']; send: (launch: string, restartAttached: boolean) => Promise<Sent> },
  ) => {
    const sent = await launch({ command, feature: asked.feature, send, open: false })
    if ('refused' in sent) {
      setRefusals((all) => [...all, { ...asked, id: crypto.randomUUID(), refused: sent }])
    }
  }
  const run = (asked: Asked, asFresh: boolean) =>
    act(asked, {
      command: 'run',
      send: (id) =>
        startRun({
          launch: id,
          feature: asked.feature,
          ...(asked.pipeline && { pipeline: asked.pipeline }),
          fresh: asFresh,
        }),
    })
  const resume = (asked: Asked) =>
    act(asked, {
      command: 'resume',
      send: (id, restartAttached) =>
        resumeRun({ launch: id, feature: asked.feature, ...(restartAttached && { restartAttached }) }),
    })
  const closeConfirm = () => setConfirming((current) => current && { ...current, open: false })
  const launchAnew = (launching: () => Promise<void>) => {
    setRefusals([])
    void launching()
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const asked = { feature: feature.trim(), pipeline: chosen }
    if (fresh) {
      setConfirming({ asked, open: true })
      return
    }
    setFeature('')
    setPipeline(undefined)
    launchAnew(() => run(asked, false))
  }
  const confirm = () => {
    if (confirming?.open !== true) {
      return
    }
    closeConfirm()
    setFeature('')
    setPipeline(undefined)
    setFresh(false)
    launchAnew(() => run(confirming.asked, true))
  }
  const shown = refusals.filter((one) => one.refused.why !== 'recorded' && one.refused.why !== 'stranded')

  return (
    <Card>
      <Card.Header>
        <Card.Title>Nouveau run</Card.Title>
        <Card.Description>
          Lance <code>bernard run</code> en arrière-plan : le viewer le suit dès qu’il démarre.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <div className="flex flex-wrap items-start gap-4">
            {actions.tracker ? (
              <TrackerIssuesField feature={feature} onChange={setFeature} />
            ) : (
              <TextField className="w-72 max-w-full" isRequired onChange={setFeature} value={feature}>
                <Label>Feature</Label>
                <Input placeholder={FEATURE_PLACEHOLDER} />
              </TextField>
            )}
            {actions.names.length > 0 && (
              <Select
                className="w-56 max-w-full"
                isRequired
                onChange={(value) => typeof value === 'string' && setPipeline(value)}
                value={chosen ?? null}
              >
                <Label>Pipeline</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {actions.names.map((name) => (
                      <ListBox.Item id={name} key={name} textValue={name}>
                        {name}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            )}
            <div className="flex items-end gap-4">
              <Checkbox isSelected={fresh} onChange={setFresh}>
                <Checkbox.Content className="flex-col items-start gap-1">
                  <Label>Repartir de zéro</Label>
                  <span className="flex h-9.5 items-center">
                    <Checkbox.Control className="size-5">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                  </span>
                </Checkbox.Content>
              </Checkbox>
              <Button isDisabled={feature.trim() === ''} type="submit">
                Lancer
              </Button>
            </div>
          </div>
          {shown.map((one) => (
            <RefusalAlert feature={one.feature} key={one.id} refused={one.refused} />
          ))}
        </form>
      </Card.Content>
      <Dialog
        footer={
          <>
            <Button onPress={closeConfirm} variant="secondary">
              Annuler
            </Button>
            <Button onPress={confirm} variant="danger">
              Repartir de zéro
            </Button>
          </>
        }
        heading={`Repartir de zéro sur ${confirming?.asked.feature ?? ''} ?`}
        onClose={closeConfirm}
        open={confirming?.open === true}
      >
        <p>{LOST}</p>
      </Dialog>
      <Dialog
        footer={
          lastRecorded && (
            <>
              <Button
                isDisabled={recorded === undefined}
                onPress={() => launchAnew(() => resume(lastRecorded))}
                variant="primary"
              >
                Reprendre
              </Button>
              <Button
                isDisabled={recorded === undefined}
                onPress={() => launchAnew(() => run(lastRecorded, true))}
                variant="danger"
              >
                Repartir de zéro
              </Button>
            </>
          )
        }
        heading={`${lastRecorded?.feature ?? ''} a déjà un record`}
        onClose={() => recorded && settle(recorded.id)}
        open={recorded !== undefined && confirming?.open !== true}
      >
        <p>Reprends-la là où elle s’est arrêtée, ou repars de zéro. {LOST}</p>
      </Dialog>
    </Card>
  )
}
