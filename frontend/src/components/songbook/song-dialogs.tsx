"use client"

import { useState } from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function TextPromptDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  initial,
  submitLabel,
  busy,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  label: string
  initial: string
  submitLabel: string
  busy?: boolean
  onSubmit: (value: string) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-[1.75rem] border border-foreground bg-sheet">
        {/* keyed so the field resets to `initial` every time the dialog opens */}
        <PromptForm key={open ? initial : "closed"} {...{ title, description, label, initial, submitLabel, busy, onSubmit }} />
      </DialogContent>
    </Dialog>
  )
}

function PromptForm({
  title,
  description,
  label,
  initial,
  submitLabel,
  busy,
  onSubmit,
}: {
  title: string
  description?: string
  label: string
  initial: string
  submitLabel: string
  busy?: boolean
  onSubmit: (value: string) => void
}) {
  const [value, setValue] = useState(initial)
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) onSubmit(value.trim())
      }}
    >
      <DialogHeader>
        <DialogTitle className="font-heading text-2xl">{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="prompt-field">{label}</Label>
        <Input
          id="prompt-field"
          value={value}
          maxLength={200}
          autoFocus
          onChange={(e) => setValue(e.target.value)}
          className="h-11 rounded-full px-4"
        />
      </div>
      <DialogFooter>
        <Button type="submit" disabled={busy || !value.trim()} className="h-10 rounded-full px-5">
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function ConfirmDeleteDialog({
  title,
  open,
  onOpenChange,
  onConfirm,
}: {
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="rounded-[1.75rem] border border-foreground bg-sheet">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-heading text-2xl">Delete “{title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The song and its PDF are removed from your songbook. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-full">Keep it</AlertDialogCancel>
          <AlertDialogAction variant="destructive" className="rounded-full" onClick={onConfirm}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
