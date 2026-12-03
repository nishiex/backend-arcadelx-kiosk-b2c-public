"use client"

import React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { UserCog, Check, X, UserRoundMinus } from "lucide-react"
import { toast } from "sonner"
import {
  MANAGEABLE_ROLES,
  fetchPendingMembers,
  fetchMembers,
  handleJoinRequest,
  removeMember,
  updateMemberRole,
  type ManageableRole,
} from "@/lib/backend-api"
import { useMe } from "@/hooks/useMe"
import { Skeleton, ErrorState, EmptyState } from "@/components/dashboard/ui"

const ROLE_LABELS: Record<string, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MANAGER: "Manager",
  STAFF: "Staff",
}

export default function UsersScreen() {
  const qc = useQueryClient()
  const { me, role, canManageMembers, isLoading: meLoading } = useMe()
  const [page, setPage] = React.useState(1)
  const pageSize = 50
  const organizationId = me?.membership?.organizationId
  const [pageOrganizationId, setPageOrganizationId] = React.useState(organizationId)
  const allowedRoles = MANAGEABLE_ROLES.filter(value => role === "OWNER" || value !== "ADMIN")

  const [error, setError] = React.useState<string | null>(null)
  const [approveRole, setApproveRole] = React.useState<Record<string, ManageableRole>>({})
  const [memberRole, setMemberRole] = React.useState<Record<string, ManageableRole>>({})

  const pendingQ = useQuery({
    queryKey: ["pending-members", organizationId, page, pageSize],
    queryFn: () => fetchPendingMembers(page, pageSize),
    enabled: canManageMembers,
    refetchInterval: 10_000,
  })
  const membersQ = useQuery({
    queryKey: ["members", organizationId],
    queryFn: fetchMembers,
    enabled: canManageMembers,
  })

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["pending-members"] })
    // Keep the dashboard's "Pending Members" stat in sync.
    qc.invalidateQueries({ queryKey: ["pendingMembers"] })
    qc.invalidateQueries({ queryKey: ["members", organizationId] })
  }

  const approveMut = useMutation({
    mutationFn: ({ id, action, role }: { id: string; action: "APPROVE" | "REJECT"; role?: ManageableRole }) =>
      handleJoinRequest(id, action, role),
    onSuccess: () => {
      toast.success("Member request updated")
      setError(null)
      invalidate()
    },
    onError: (e: Error) => { toast.error(e.message); setError(e.message); invalidate() },
  })

  const roleMut = useMutation({
    mutationFn: ({ id, role }: { id: string; role: ManageableRole }) => updateMemberRole(id, role),
    onSuccess: () => {
      toast.success("Member role updated")
      setError(null)
      invalidate()
    },
    onError: (e: Error) => { toast.error(e.message); setError(e.message); invalidate() },
  })

  const removeMut = useMutation({
    mutationFn: (id: string) => removeMember(id),
    onSuccess: () => {
      toast.success("Member removed")
      setError(null)
      invalidate()
    },
    onError: (e: Error) => { toast.error(e.message); setError(e.message); invalidate() },
  })

  const memberMutationPending = approveMut.isPending || roleMut.isPending || removeMut.isPending

  const pending = pendingQ.data?.data ?? []
  const members = membersQ.data ?? []
  const total = pendingQ.data?.meta.total ?? 0
  const totalPages = Math.max(1, pendingQ.data?.meta.totalPages ?? 1)
  // Adjust before rendering children when the scope or last available page changes.
  if (pageOrganizationId !== organizationId) {
    setPageOrganizationId(organizationId)
    setPage(1)
  } else if (pendingQ.data && page > totalPages) setPage(totalPages)

  if (meLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!canManageMembers) {
    return (
      <div className="mx-auto max-w-4xl">
        <EmptyState
          className="py-20"
          icon={<UserCog size={30} />}
          message="You don't have permission to manage members."
        />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
        <p className="mt-1 text-sm text-muted-foreground">View active users and review people requesting to join your organization.</p>
      </div>

      <div className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3"><h2 className="text-sm font-semibold tracking-tight">Active Users <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{members.length}</span></h2></div>
        {membersQ.isLoading ? <div className="p-4"><Skeleton className="h-12 w-full" /></div> : membersQ.isError ? <ErrorState className="py-10" message="Couldn't load active users." onRetry={() => membersQ.refetch()} /> : !members.length ? <EmptyState className="py-10" icon={<UserCog size={30} />} message="No active users found." /> : <ul className="divide-y divide-border/60">{members.map(member => {
          const isSelf = member.user.id === me?.id
          const canManageMember = !isSelf && member.role !== null && member.role !== undefined &&
            (role === "OWNER" || (role === "ADMIN" && member.role !== "OWNER" && member.role !== "ADMIN"))
          const selectedRole = memberRole[member.id] ?? (member.role === "ADMIN" || member.role === "MANAGER" || member.role === "STAFF" ? member.role : "STAFF")
          const roleOptions = role === "OWNER" ? MANAGEABLE_ROLES : MANAGEABLE_ROLES.filter(value => value !== "ADMIN")
          return <li key={member.id} className="flex flex-wrap items-center gap-3 px-4 py-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">{member.user.name.slice(0, 2).toUpperCase()}</span><div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{member.user.name}{isSelf && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}</div><div className="truncate text-xs text-muted-foreground">{member.user.email}</div></div><span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">{ROLE_LABELS[member.role ?? "STAFF"] ?? member.role ?? "Member"}</span>{canManageMember && <><select aria-label={`New role for ${member.user.name}`} disabled={memberMutationPending} value={selectedRole} onChange={(e) => setMemberRole(p => ({ ...p, [member.id]: e.target.value as ManageableRole }))} className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none focus:ring-2 focus:ring-primary/40">{roleOptions.map(value => <option key={value} value={value}>{ROLE_LABELS[value]}</option>)}</select><button type="button" disabled={memberMutationPending || selectedRole === member.role} onClick={() => roleMut.mutate({ id: member.id, role: selectedRole })} className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium transition hover:bg-muted disabled:opacity-50">Save</button><button type="button" disabled={memberMutationPending} onClick={() => { if (window.confirm(`Remove ${member.user.name} from this organization?`)) removeMut.mutate(member.id) }} className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/30 px-3 py-1.5 text-xs font-medium text-destructive transition hover:bg-destructive/10 disabled:opacity-50"><UserRoundMinus size={14} /> Remove</button></>}</li>
        })}</ul>}
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold tracking-tight">
            Pending Join Requests
            {total > 0 && (
              <span className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                {total}
              </span>
            )}
          </h2>
        </div>

        {pendingQ.isLoading ? (
          <div className="divide-y divide-border">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 p-4">
                <Skeleton className="h-9 w-9 rounded-full" />
                <Skeleton className="h-9 flex-1" />
                <Skeleton className="h-8 w-40" />
              </div>
            ))}
          </div>
        ) : pendingQ.isError ? (
          <ErrorState className="py-12" message="Couldn't load join requests." onRetry={() => pendingQ.refetch()} />
        ) : !pending.length ? (
          <EmptyState className="py-14" icon={<UserCog size={30} />} message="No pending join requests." />
        ) : (
          <ul className="divide-y divide-border/60">
            {pending.map((req) => {
              const requestedRole = MANAGEABLE_ROLES.includes(req.role as ManageableRole)
                ? req.role as ManageableRole
                : "STAFF"
              const selectedRole = approveRole[req.id] ?? requestedRole
              const chosen = allowedRoles.includes(selectedRole) ? selectedRole : "STAFF"
              return (
                <li key={req.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                    {(req.user?.name ?? "?").slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{req.user?.name ?? "—"}</div>
                    <div className="truncate text-xs text-muted-foreground">{req.user?.email ?? "—"}</div>
                  </div>
                  <select
                    aria-label={`Role for ${req.user?.name ?? "member"}`}
                    disabled={memberMutationPending}
                    value={chosen}
                    onChange={(e) =>
                      setApproveRole((p) => ({ ...p, [req.id]: e.target.value as ManageableRole }))
                    }
                    className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    {allowedRoles.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => approveMut.mutate({ id: req.id, action: "APPROVE", role: chosen })}
                    disabled={memberMutationPending}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                  >
                    <Check size={14} /> Approve
                  </button>
                  <button
                    onClick={() => approveMut.mutate({ id: req.id, action: "REJECT" })}
                    disabled={memberMutationPending}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium transition hover:bg-muted disabled:opacity-50"
                  >
                    <X size={14} /> Reject
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {!pendingQ.isLoading && !pendingQ.isError && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <p role="status">{total ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total} requests` : "0 pending requests"} · Page {page} of {totalPages}{pendingQ.isFetching && " · Updating…"}</p>
            <nav aria-label="Member request pagination" className="flex gap-2">
              <button type="button" disabled={page <= 1 || pendingQ.isFetching || memberMutationPending} onClick={() => setPage(value => value - 1)} className="rounded-md border border-border px-3 py-2 hover:bg-muted disabled:opacity-50">Previous</button>
              <button type="button" disabled={page >= totalPages || pendingQ.isFetching || memberMutationPending} onClick={() => setPage(value => value + 1)} className="rounded-md border border-border px-3 py-2 hover:bg-muted disabled:opacity-50">Next</button>
            </nav>
          </div>
        )}
      </div>
    </div>
  )
}
