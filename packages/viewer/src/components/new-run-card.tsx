import { Button, Card, Checkbox, Input, Label, ListBox, Select, TextField } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import type { Launch } from '../../shared/actions.ts'
import { actionsQuery, resumeRun, type Sent, startRun } from '../api.ts'
import { type Refused, useLaunches } from '../run/launch.tsx'
import { Dialog } from './dialog.tsx'
import { RefusalAlert } from './launch.tsx'

const LOST = 'Ses branches, records compris, sont remises à la base : le travail déjà fait est perdu.'

interface Asked {
  feature: string
  pipeline: string | undefined
}

interface Refusal extends Asked {
  id: string
  refused: Refused
}

export function NewRunCard() {
  const { data: pipelines } = useQuery(actionsQuery)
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
  if (pipelines === undefined) {
    return null
  }
  const chosen = pipeline ?? pipelines.defaultPipeline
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
          <div className="flex flex-wrap items-end gap-4">
            <TextField className="w-72 max-w-full" isRequired onChange={setFeature} value={feature}>
              <Label>Feature</Label>
              <Input placeholder="slug ou clé du tracker" />
            </TextField>
            {pipelines.names.length > 0 && (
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
                    {pipelines.names.map((name) => (
                      <ListBox.Item id={name} key={name} textValue={name}>
                        {name}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            )}
            <Checkbox isSelected={fresh} onChange={setFresh}>
              <Checkbox.Content className="flex-col items-start gap-1">
                <Label>Repartir de zéro</Label>
                <span className="flex h-9 items-center">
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
