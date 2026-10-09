"use client"

import * as React from "react"
import { Toast as ToastPrimitive } from "@base-ui/react/toast"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { XIcon, CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

type NotificationContent = { id: string; content: React.ReactNode };

type ProtectedNotification = Readonly<NotificationContent>
const toast = ToastPrimitive.createToastManager()

function ToastProvider({ ...props }: ToastPrimitive.Provider.Props) {
  return <ToastPrimitive.Provider {...props} />
}

function ToastPortal({ ...props }: ToastPrimitive.Portal.Props) {
  return <ToastPrimitive.Portal data-slot="toast-portal" {...props} />
}

function ToastViewport({ className, ...props }: ToastPrimitive.Viewport.Props) {
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      className={cn(
        "pointer-events-auto flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain p-1 outline-none",
        className
      )}
      {...props}
    />
  )
}

function Toast({ className, ...props }: ToastPrimitive.Root.Props) {
  return (
    <ToastPrimitive.Root
      data-slot="toast"
      className={cn(
        "group/toast pointer-events-auto relative w-full shrink-0 rounded-2xl border bg-popover text-popover-foreground shadow-lg outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        "[transform:translateX(var(--toast-swipe-movement-x))_translateY(var(--toast-swipe-movement-y))] transition-[transform,opacity] duration-300 motion-reduce:transition-none",
        "data-limited:hidden data-starting-style:opacity-0 data-ending-style:opacity-0",
        "data-ending-style:data-[swipe-direction=down]:translate-y-full data-ending-style:data-[swipe-direction=up]:-translate-y-full",
        "data-ending-style:data-[swipe-direction=left]:-translate-x-full data-ending-style:data-[swipe-direction=right]:translate-x-full",
        className
      )}
      {...props}
    />
  )
}

function ToastContent({ className, ...props }: ToastPrimitive.Content.Props) {
  return (
    <ToastPrimitive.Content
      data-slot="toast-content"
      className={cn(
        "flex h-full items-center gap-3 overflow-hidden p-4 transition-opacity duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
        className
      )}
      {...props}
    />
  )
}

function ToastTitle({ className, ...props }: ToastPrimitive.Title.Props) {
  return (
    <ToastPrimitive.Title
      data-slot="toast-title"
      className={cn("text-sm font-medium", className)}
      {...props}
    />
  )
}

function ToastDescription({
  className,
  ...props
}: ToastPrimitive.Description.Props) {
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function ToastAction({
  className,
  render = <Button variant="outline" size="sm" />,
  ...props
}: ToastPrimitive.Action.Props) {
  return (
    <ToastPrimitive.Action
      data-slot="toast-action"
      render={render}
      className={cn("min-h-11 min-w-11 shrink-0", className)}
      {...props}
    />
  )
}

function ToastClose({
  className,
  children,
  render = <Button variant="ghost" size="icon-sm" />,
  ...props
}: ToastPrimitive.Close.Props) {
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      aria-label="ปิดการแจ้งเตือน"
      render={render}
      className={cn(
        "relative min-h-11 min-w-11 shrink-0 text-muted-foreground after:absolute after:-inset-2 after:content-[''] hover:text-foreground",
        className
      )}
      {...props}
    >
      {children ?? (
        <XIcon aria-hidden="true" />
      )}
    </ToastPrimitive.Close>
  )
}

type ToastIconProps = { type: string | undefined };

function ToastIcon({ type }: ToastIconProps) {
  let icon: React.ReactNode = null

  if (type === "success") {
    icon = (
      <CircleCheckIcon aria-hidden="true" />
    )
  }

  if (type === "info") {
    icon = (
      <InfoIcon aria-hidden="true" />
    )
  }

  if (type === "warning") {
    icon = (
      <TriangleAlertIcon aria-hidden="true" />
    )
  }

  if (type === "error") {
    icon = (
      <OctagonXIcon className="text-destructive" aria-hidden="true" />
    )
  }

  if (type === "loading") {
    icon = (
      <Loader2Icon className="animate-spin" aria-hidden="true" />
    )
  }

  if (!icon) {
    return null
  }

  return (
    <span
      data-slot="toast-icon"
      className="shrink-0 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
    >
      {icon}
    </span>
  )
}

function ToastList() {
  const { toasts } = ToastPrimitive.useToastManager()
  return toasts.map((toastItem) => (
    <Toast key={toastItem.id} toast={toastItem}>
      <ToastContent>
        <ToastIcon type={toastItem.type} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <ToastTitle />
          <ToastDescription />
        </div>
        <ToastAction />
        <ToastClose />
      </ToastContent>
    </Toast>
  ))
}

type ProtectedLaneProps = {
  notifications: readonly ProtectedNotification[]
  className: string
  keyboardEntry: boolean
};

function ProtectedLane({ notifications, className, keyboardEntry }: ProtectedLaneProps) {
  const { toasts, add, close } = ToastPrimitive.useToastManager()
  const region = React.useRef<HTMLDivElement>(null)
  const focusedID = React.useRef<string | undefined>(undefined)
  const previousFocus = React.useRef<HTMLElement | null>(null)

  React.useEffect(() => {
    const element = region.current
    if (!keyboardEntry || !element) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "F6" || event.target === element) return
      event.preventDefault()
      element.focus({ preventScroll: true })
    }
    const win = element.ownerDocument.defaultView
    win?.addEventListener("keydown", handleKeyDown)
    return () => win?.removeEventListener("keydown", handleKeyDown)
  }, [keyboardEntry])

  React.useLayoutEffect(() => {
    for (const notification of notifications) {
      if (!toasts.some(item => item.id === notification.id && item.transitionStatus !== "ending")) add({ id: notification.id, timeout: 0 })
    }
    for (const item of toasts) {
      if (!notifications.some(notification => notification.id === item.id) && item.transitionStatus !== "ending") close(item.id)
    }
    if ((focusedID.current && !notifications.some(item => item.id === focusedID.current)) ||
      (notifications.length === 0 && region.current?.ownerDocument.activeElement === region.current)) {
      const next = notifications.length > 0
        ? region.current?.querySelector<HTMLElement>("button:not(:disabled)") ?? region.current
        : previousFocus.current?.isConnected ? previousFocus.current : null
      focusedID.current = undefined
      if (next) next.focus({ preventScroll: true })
      else region.current?.blur()
    }
  }, [notifications, toasts, add, close])

  return (
    <div ref={region} role="region" aria-label="รายการที่ Undo หรือ ตรวจข้อมูลล่าสุดได้" tabIndex={-1}
      className={cn("pointer-events-auto min-h-0 overflow-y-auto overscroll-contain p-1 outline-none focus-visible:outline-2 focus-visible:outline-ring", className)}
      onFocusCapture={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
          previousFocus.current = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Tab" && event.shiftKey && event.target === event.currentTarget && previousFocus.current?.isConnected) {
          event.preventDefault()
          previousFocus.current.focus({ preventScroll: true })
        }
      }}
      onBlurCapture={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) focusedID.current = undefined
      }}>
      <div className="flex flex-col gap-3">
        {notifications.map(notification => {
          const item = toasts.find(item => item.id === notification.id)
          return item && <Toast key={item.id} toast={item} swipeDirection={[]} className="touch-pan-y transition-none"
            onFocusCapture={() => { focusedID.current = item.id }}
            onKeyDown={(event) => { if (event.key === "Escape") event.preventBaseUIHandler() }}>
            <ToastContent>{notification.content}</ToastContent>
          </Toast>
        })}
        {toasts.filter(item => !notifications.some(notification => notification.id === item.id)).map(item => (
          <Toast key={item.id} toast={item} swipeDirection={[]} hidden className="transition-none" />
        ))}
      </div>
      <div className="sr-only" aria-live="polite" aria-relevant="additions">
        {notifications.map(item => <span key={item.id}>มีรายการที่ Undo หรือ ตรวจข้อมูลล่าสุดได้ </span>)}
      </div>
    </div>
  )
}

type NotificationHostProps = { protectedNotifications: readonly ProtectedNotification[] };

function NotificationHost({ protectedNotifications }: NotificationHostProps) {
  const { toasts } = ToastPrimitive.useToastManager()
  const hasGeneric = toasts.some(item => item.transitionStatus !== "ending")
  const hasProtected = protectedNotifications.length > 0
  const laneHeight = hasGeneric && hasProtected ? "max-h-[calc((var(--notification-height)-0.75rem)/2)]" : "max-h-(--notification-height)"

  return <div className="pointer-events-none fixed inset-x-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-50 mx-auto flex max-h-(--notification-height) w-auto max-w-sm flex-col gap-3 [--notification-height:calc(100dvh-112px-env(safe-area-inset-bottom)-env(safe-area-inset-top))] md:inset-x-auto md:right-6 md:bottom-6 md:mx-0 md:w-full md:[--notification-height:calc(100dvh-48px-env(safe-area-inset-top))]">
    <ToastViewport className={cn(laneHeight, !hasGeneric && "hidden")}><ToastList /></ToastViewport>
    <ToastProvider limit={Infinity} timeout={0}>
      <ProtectedLane notifications={protectedNotifications} keyboardEntry={toasts.length === 0 && hasProtected} className={cn(laneHeight, !hasProtected && "sr-only")} />
    </ToastProvider>
  </div>
}

type ToasterProtectedOptions = { protectedNotifications?: readonly ProtectedNotification[] };

function Toaster({
  children,
  toastManager = toast,
  limit = 5,
  protectedNotifications = [],
  ...props
}: ToastPrimitive.Provider.Props & ToasterProtectedOptions) {
  return (
    <ToastProvider toastManager={toastManager} limit={limit} {...props}>
      {children}
      <ToastPortal>
        <NotificationHost protectedNotifications={protectedNotifications} />
      </ToastPortal>
    </ToastProvider>
  )
}

const createToastManager = ToastPrimitive.createToastManager
const useToastManager = ToastPrimitive.useToastManager

export {
  Toaster,
  Toast,
  ToastAction,
  ToastClose,
  ToastContent,
  ToastDescription,
  ToastPortal,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  createToastManager,
  toast,
  useToastManager,
}
