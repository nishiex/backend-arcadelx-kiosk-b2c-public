"use client"

import { useQuery } from "@tanstack/react-query"
import {
  fetchMe,
  type Me,
  type OrgType,
  type Role,
  type PermissionModule,
  type PermissionAction,
} from "@/lib/backend-api"

export type Permissions = {
  me: Me | undefined
  isLoading: boolean
  isError: boolean
  orgType: OrgType | null
  role: Role | null
  orgName: string | null
  /** COMPANY can mint kiosks and manage members. */
  isCompany: boolean
  /** The Company OWNER is the highest-level Master Admin. */
  isMasterAdmin: boolean
  /** Active Company or Distributor OWNER/ADMIN members may view scoped analytics. */
  canViewAnalytics: boolean
  isDistributor: boolean
  /** COMPANY or DISTRIBUTOR — the two org types that transact. */
  canTransact: boolean
  /** Members management is COMPANY + OWNER/ADMIN. */
  canManageMembers: boolean
  /** Roles & permissions management is COMPANY + OWNER/ADMIN only. */
  canManageRoles: boolean
  /** Network + agreements need OWNER/ADMIN (agreements are OWNER-only). */
  canManageNetwork: boolean
  canManageAgreements: boolean
  canManageDistributors: boolean
  /** Active Distributor members may view their connected Partners. */
  canViewPartners: boolean
  canRegisterPartners: boolean
  canReviewRequests: boolean
  /** Only the Company OWNER (Master Admin) may view network connection requests/history. */
  canReviewNetworkRequests: boolean
  canViewRevenue: boolean
  /** Payment gateway administration is COMPANY + OWNER/ADMIN only. */
  canManageGateways: boolean
  /** Active Company OWNER/ADMIN members may view the Mothership Ads library. */
  canViewAds: boolean
  /** Company members and IP Party members may access IP views. */
  canViewIp: boolean
  /** Uploading, editing, and deleting Ads is limited to the Company OWNER. */
  canManageAds: boolean
  /** Devices are visible for the current org; Company fleet visibility is master-admin only. */
  canViewDevices: boolean
  /** Company master admins may apply prices; other orgs may submit requests. */
  canManageDevicePrices: boolean
  /** Reads the price-request queue: Company reviewers, and Distributor admins (read-only). */
  canViewDevicePriceRequests: boolean
  canReviewDevicePriceRequests: boolean
  canRequestDevicePrices: boolean
  /** Effective permission keys ("MODULE:ACTION"). */
  permissions: string[]
  /** Fine-grained matrix check. OWNER always passes (never locked out). */
  can: (module: PermissionModule, action: PermissionAction) => boolean
}

export function useMe(): Permissions {
  const { data: me, isLoading, isError } = useQuery({
    queryKey: ["me"],
    queryFn: fetchMe,
    staleTime: 1000 * 60 * 5,
    // Recheck organization access while a Distributor has the dashboard open.
    refetchInterval: query => query.state.data?.membership?.organization.type === "DISTRIBUTOR" ? 30000 : false,
    refetchOnWindowFocus: "always",
    retry: 1,
  })

  const orgType = me?.membership?.organization.type ?? null
  const role = me?.membership?.role ?? null
  const orgName = me?.membership?.organization.name ?? null
  const isIpParty = orgType === "IP_PARTY"

  const isCompany = orgType === "COMPANY"
  const isActiveMember = !isError && me?.membership?.status === "ACTIVE"
  const isMasterAdmin = isActiveMember && isCompany && role === "OWNER"
  const isDistributor = orgType === "DISTRIBUTOR"
  const canTransact = isActiveMember && (isCompany || isDistributor)
  const isOwnerOrAdmin = role === "OWNER" || role === "ADMIN"
  // A Partner placed directly under the Company works with the Company; one under a
  // Distributor reports to that Distributor, so it must not see the request action.
  const isCompanyPartner =
    orgType === "PARTNER" && me?.membership?.organization?.parentOrg?.type === "COMPANY"
  const canViewAnalytics = !isError && me?.membership?.status === "ACTIVE" && (isCompany || isDistributor) && isOwnerOrAdmin

  const permissions = me?.permissions ?? []
  const permSet = new Set(permissions)
  const can = (module: PermissionModule, action: PermissionAction): boolean =>
    isActiveMember && (role === "OWNER" || permSet.has(`${module}:${action}`))

  return {
    me,
    isLoading,
    isError,
    orgType,
    role,
    orgName,
    isCompany,
    isMasterAdmin,
    canViewAnalytics,
    isDistributor,
    canTransact,
    canManageMembers: isActiveMember && isCompany && isOwnerOrAdmin,
    canManageRoles: isActiveMember && isCompany && isOwnerOrAdmin,
    canManageNetwork: canTransact && isOwnerOrAdmin,
    canManageAgreements: canTransact && role === "OWNER",
    /** Only a company admin/super-admin (OWNER/ADMIN) may add distributors. */
    canManageDistributors: isActiveMember && isCompany && isOwnerOrAdmin,
    canViewPartners: !isError && me?.membership?.status === "ACTIVE" &&
      ((isCompany && isMasterAdmin) || (isDistributor && (isOwnerOrAdmin || role === "MANAGER"))),
    canRegisterPartners: !isError && me?.membership?.status === "ACTIVE" && ((isCompany && isMasterAdmin) || (isDistributor && isOwnerOrAdmin)),
    canReviewRequests: me?.membership?.status === "ACTIVE" && isOwnerOrAdmin,
    canReviewNetworkRequests: me?.membership?.status === "ACTIVE" && isMasterAdmin,
    canViewRevenue: !isError && me?.membership?.status === "ACTIVE" &&
      ((isOwnerOrAdmin || role === "MANAGER") && (isCompany || isDistributor || orgType === "PARTNER") || isIpParty),
    canManageGateways: !isError && me?.membership?.status === "ACTIVE" && isCompany && isOwnerOrAdmin,
    canViewAds: !isError && me?.membership?.status === "ACTIVE" && isCompany && isOwnerOrAdmin,
    canViewIp: !isError && me?.membership?.status === "ACTIVE" && (isCompany || isIpParty),
    canManageAds: !isError && me?.membership?.status === "ACTIVE" && isMasterAdmin,
    /**
     * The Mothership device fleet is operational data the whole network already sees, so it
     * matches the revenue read scope: COMPANY/DISTRIBUTOR/PARTNER OWNER/ADMIN/MANAGER.
     */
    canViewDevices:
      !isError &&
      me?.membership?.status === "ACTIVE" &&
      (isOwnerOrAdmin || role === "MANAGER") &&
      ((isCompany && isOwnerOrAdmin) || isDistributor || orgType === "PARTNER"),
    /**
     * Changing a game's price writes to live hardware (it alters what a deployed kiosk
     * charges), so it is kept as narrow as the gateway admin surface.
     */
    canManageDevicePrices:
      !isError && me?.membership?.status === "ACTIVE" && isCompany && isOwnerOrAdmin,
    canViewDevicePriceRequests:
      !isError &&
      me?.membership?.status === "ACTIVE" &&
      (isOwnerOrAdmin || role === "MANAGER") &&
      (isCompany || isDistributor || orgType === "PARTNER"),
    canReviewDevicePriceRequests:
      !isError && me?.membership?.status === "ACTIVE" && isCompany && isOwnerOrAdmin,
    canRequestDevicePrices:
      !isError &&
      me?.membership?.status === "ACTIVE" &&
      (isDistributor || isCompanyPartner) &&
      (isOwnerOrAdmin || role === "MANAGER"),
    permissions,
    can,
  }
}
