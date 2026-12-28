import { Button, Card, Checkbox, Input, Label, ListBox, Select, TextField } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import type { Launch } from '#viewer/shared/actions.ts'
import { actionsQuery, resumeRun, type Sent, startRun } from '#viewer/src/api.ts'
import { Dialog } from '#viewer/src/components/dialog.tsx'
import { TrackerIssuesField } from '#viewer/src/components/tracker-issues-field.tsx'
import { type Refused, useLaunches } from '#viewer/src/run/launch.tsx'
import { RefusalAlert } from './launch.tsx'

const GENERATED_PLACEHOLDER = 'généré par Bernard'

const FEATURE_PLACEHOLDER = 'slug ou clé du tracker'

const LOST = 'Ses branches, records compris, sont remises à la base : le travail déjà fait est perdu.'

interface Asked {
  feature: string | undefined
  pipeline: string | undefined
}

const labelOf = ({ feature, pipeline }: Asked) => feature ?? pipeline ?? ''

interface Refusal extends Asked {
  id: string
  refused: Refused
}

const resumableOf = (refusal: Refusal | undefined) =>
  refusal?.feature === undefined ? undefined : { ...refusal, feature: refusal.feature }

function FeatureField({
  tracker,
  generated,
  feature,
  onChange,
}: {
  tracker: boolean
  generated: boolean
  feature: string
  onChange: (feature: string) => void
}) {
  const placeholder = generated ? GENERATED_PLACEHOLDER : FEATURE_PLACEHOLDER
  return tracker ? (
    <TrackerIssuesField
      feature={feature}
      placeholder={placeholder}
      isDisabled={generated}
      isRequired={!generated}
      onChange={onChange}
    />
  ) : (
    <TextField
      className="w-72 max-w-full"
      isDisabled={generated}
      isRequired={!generated}
      onChange={onChange}
      value={feature}
    >
      <Label>Feature</Label>
      <Input placeholder={placeholder} />
    </TextField>
  )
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
  const generates = (name: string | undefined) => name !== undefined && actions.generated.includes(name)
  const generated = generates(chosen)
  const choosePipeline = (name: string) => {
    setPipeline(name)
    if (generates(name)) {
      setFeature('')
      setFresh(false)
    }
  }
  const settle = (id: string) => setRefusals((all) => all.filter((one) => one.id !== id))
  const act = async (
    asked: Asked,
    {
      command,
      send,
    }: { command: Launch['command']; send: (launch: string, restartAttached: boolean) => Promise<Sent> },
  ) => {
    const sent = await launch({ command, feature: labelOf(asked), send, open: false })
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
          ...(asked.feature !== undefined && { feature: asked.feature }),
          ...(asked.pipeline && { pipeline: asked.pipeline }),
          fresh: asFresh,
        }),
    })
  const resume = (asked: Asked & { feature: string }) =>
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
    const asked = { feature: generated ? undefined : feature.trim(), pipeline: chosen }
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
  const resumable = resumableOf(lastRecorded)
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
            {actions.names.length > 0 && (
              <Select
                className="w-56 max-w-full"
                isRequired
                onChange={(value) => typeof value === 'string' && choosePipeline(value)}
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
            <FeatureField tracker={actions.tracker} generated={generated} feature={feature} onChange={setFeature} />
            <div className="flex items-end gap-4">
              <Checkbox isDisabled={generated} isSelected={fresh} onChange={setFresh}>
                <Checkbox.Content className="flex-col items-start gap-1">
                  <Label>Repartir de zéro</Label>
                  <span className="flex h-9.5 items-center">
                    <Checkbox.Control className="size-5">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                  </span>
                </Checkbox.Content>
              </Checkbox>
              <Button isDisabled={!generated && feature.trim() === ''} type="submit">
                Lancer
              </Button>
            </div>
          </div>
          {shown.map((one) => (
            <RefusalAlert feature={labelOf(one)} key={one.id} refused={one.refused} />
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
        heading={`Repartir de zéro sur ${confirming === undefined ? '' : labelOf(confirming.asked)} ?`}
        onClose={closeConfirm}
        open={confirming?.open === true}
      >
        <p>{LOST}</p>
      </Dialog>
      <Dialog
        footer={
          resumable && (
            <>
              <Button
                isDisabled={recorded === undefined}
                onPress={() => launchAnew(() => resume(resumable))}
                variant="primary"
              >
                Reprendre
              </Button>
              <Button
                isDisabled={recorded === undefined}
                onPress={() => launchAnew(() => run(resumable, true))}
                variant="danger"
              >
                Repartir de zéro
              </Button>
            </>
          )
        }
        heading={`${lastRecorded === undefined ? '' : labelOf(lastRecorded)} a déjà un record`}
        onClose={() => recorded && settle(recorded.id)}
        open={recorded !== undefined && confirming?.open !== true}
      >
        <p>Reprends-la là où elle s’est arrêtée, ou repars de zéro. {LOST}</p>
      </Dialog>
    </Card>
  )
}
