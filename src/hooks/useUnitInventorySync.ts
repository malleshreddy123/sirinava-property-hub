import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchPropertyById,
  fetchPropertyUnits,
  subscribePropertyById,
  subscribePropertyUnits,
  syncCostSheetUnitsBatch,
  upsertPropertyUnitStatus,
} from '../services/propertyService';
import {
  PropertyRecord,
  PropertyUnitItem,
  UnitAvailabilityStatus,
} from '../types/property';
import { applyCostSheetAvailabilityOverrides } from '../utils/costSheetAvailability';
import {
  buildPropertyUnitInventory,
  PropertyUnitInventorySummary,
  summarizePropertyUnitInventory,
} from '../utils/unitInventory';

export interface UseUnitInventorySyncOptions {
  property: PropertyRecord;
  isAdmin: boolean;
  adminUid?: string;
  pollIntervalMs?: number;
}

export interface UseUnitInventorySyncResult {
  liveProperty: PropertyRecord;
  inventory: PropertyUnitInventorySummary;
  loading: boolean;
  refreshing: boolean;
  updatingUnitId: string | null;
  statusActionError: string | null;
  costSheetMatchedCount: number;
  costSheetSummaries: string[];
  lastSyncedAt: number | null;
  refreshInventory: () => Promise<void>;
  updateUnitStatus: (
    unit: PropertyUnitItem,
    nextStatus: UnitAvailabilityStatus
  ) => Promise<void>;
}

const DEFAULT_POLL_INTERVAL_MS = 30_000;

function isTransientNetworkError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('failed to get document') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('exhausted')
  );
}

export function useUnitInventorySync({
  property,
  isAdmin,
  adminUid,
  pollIntervalMs: _pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
}: UseUnitInventorySyncOptions): UseUnitInventorySyncResult {
  const [liveProperty, setLiveProperty] = useState<PropertyRecord>(property);
  const [persistedUnits, setPersistedUnits] = useState<Partial<PropertyUnitItem>[]>(
    []
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [updatingUnitId, setUpdatingUnitId] = useState<string | null>(null);
  const [statusActionError, setStatusActionError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const isMountedRef = useRef(true);
  const syncedFingerprintsRef = useRef<Set<string>>(new Set());
  const syncInFlightRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setLiveProperty(property);
  }, [property]);

  const performFetch = useCallback(
    async (isInitial: boolean, forceRefresh = false) => {
      if (!isMountedRef.current) return;
      if (isInitial) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }

      try {
        const [fetchedProperty, fetchedUnits] = await Promise.all([
          fetchPropertyById(property.id, { forceRefresh }).catch(() => null),
          fetchPropertyUnits(property.id, isAdmin, { forceRefresh }),
        ]);
        if (!isMountedRef.current) return;

        if (fetchedProperty) {
          setLiveProperty(fetchedProperty);
        }
        setPersistedUnits(fetchedUnits);
        setLastSyncedAt(Date.now());
      } catch (err) {
        if (!isMountedRef.current) return;
        if (isInitial && !isTransientNetworkError(err)) {
          console.error('Failed to fetch unit inventory:', err);
          setPersistedUnits([]);
        }
      } finally {
        if (isMountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [property.id, isAdmin]
  );

  useEffect(() => {
    setStatusActionError(null);
    setPersistedUnits([]);
    setLoading(true);

    const unsubProperty = subscribePropertyById(property.id, (docProperty) => {
      if (!isMountedRef.current || !docProperty) return;
      setLiveProperty(docProperty);
      setLastSyncedAt(Date.now());
    });

    const unsubUnits = subscribePropertyUnits(property.id, isAdmin, (items) => {
      if (!isMountedRef.current) return;
      setPersistedUnits(items);
      setLoading(false);
      setLastSyncedAt(Date.now());
    });

    return () => {
      unsubProperty();
      unsubUnits();
    };
  }, [property.id, isAdmin]);

  const reconciliation = useMemo(() => {
    const baseInventory = buildPropertyUnitInventory(liveProperty, persistedUnits);
    const costSheetResult = applyCostSheetAvailabilityOverrides(
      baseInventory.units,
      liveProperty
    );
    const summary = summarizePropertyUnitInventory(
      costSheetResult.units,
      liveProperty
    );
    return {
      inventory: summary,
      costSheetResult,
    };
  }, [liveProperty, persistedUnits]);

  // Persist explicit parsed cost-sheet status updates to Firestore once per fingerprint when signed in as admin
  useEffect(() => {
    if (loading || !isAdmin || !adminUid) return;
    const { signals, changedNonPersistedUnits } = reconciliation.costSheetResult;
    if (!signals.hasExplicitRules || changedNonPersistedUnits.length === 0) {
      return;
    }

    const syncKey = `${liveProperty.id}::${signals.fingerprint}`;
    if (
      syncedFingerprintsRef.current.has(syncKey) ||
      syncInFlightRef.current
    ) {
      return;
    }

    syncedFingerprintsRef.current.add(syncKey);
    syncInFlightRef.current = true;

    void syncCostSheetUnitsBatch({
      propertyId: liveProperty.id,
      publishStatus: liveProperty.publishStatus,
      units: changedNonPersistedUnits,
      uid: adminUid,
    })
      .catch((err) => {
        if (isTransientNetworkError(err)) {
          syncedFingerprintsRef.current.delete(syncKey);
        }
      })
      .finally(() => {
        syncInFlightRef.current = false;
      });
  }, [
    loading,
    isAdmin,
    adminUid,
    liveProperty.id,
    liveProperty.publishStatus,
    reconciliation.costSheetResult,
  ]);

  const refreshInventory = useCallback(async () => {
    await performFetch(false, true);
  }, [performFetch]);

  const updateUnitStatus = useCallback(
    async (unit: PropertyUnitItem, nextStatus: UnitAvailabilityStatus) => {
      if (!isAdmin || !adminUid || unit.status === nextStatus) return;
      setUpdatingUnitId(unit.id);
      setStatusActionError(null);
      try {
        await upsertPropertyUnitStatus({
          propertyId: liveProperty.id,
          publishStatus: liveProperty.publishStatus,
          unit,
          status: nextStatus,
          uid: adminUid,
        });
        if (!isMountedRef.current) return;
        setPersistedUnits((prev) => {
          const filtered = prev.filter((p) => p.id !== unit.id);
          return [
            ...filtered,
            {
              id: unit.id,
              propertyId: liveProperty.id,
              publishStatus: liveProperty.publishStatus,
              unitNumber: unit.unitNumber,
              blockName: unit.blockName,
              floorNumber: unit.floorNumber,
              status: nextStatus,
              unitCategory: unit.unitCategory,
              sellerType: unit.sellerType,
              paymentPlans: unit.paymentPlans,
              configId: unit.configId,
              configLabel: unit.configLabel,
              bhk: unit.bhk,
              areaSqFt: unit.areaSqFt,
              plotSizeSqYards: unit.plotSizeSqYards,
              facing: unit.facing,
              price: unit.price,
              priceFormatted: unit.priceFormatted,
              notes: unit.notes,
              isPersisted: true,
            },
          ];
        });
        setLastSyncedAt(Date.now());
      } catch (err) {
        if (isMountedRef.current) {
          setStatusActionError(
            err instanceof Error ? err.message : 'Unable to update unit status.'
          );
        }
      } finally {
        if (isMountedRef.current) {
          setUpdatingUnitId(null);
        }
      }
    },
    [isAdmin, adminUid, liveProperty.id, liveProperty.publishStatus]
  );

  return {
    liveProperty,
    inventory: reconciliation.inventory,
    loading,
    refreshing,
    updatingUnitId,
    statusActionError,
    costSheetMatchedCount: reconciliation.costSheetResult.costSheetMatchedCount,
    costSheetSummaries: reconciliation.costSheetResult.signals.summaries,
    lastSyncedAt,
    refreshInventory,
    updateUnitStatus,
  };
}
