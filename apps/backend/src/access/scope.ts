import { HttpStatus } from '@nestjs/common';
import { ApiError } from '../common/api-error';
import type { AccessContext } from './access-context';

/**
 * Branch scope ke niyam (docs/09) - saari services yahi helpers use karti hain:
 *  - Query hamesha `instituteId = ctx.instituteId` (client se kabhi nahi)
 *  - List: branchWhere(ctx) se sirf allowed branches
 *  - Ek record padhna: scope ke bahar / doosre institute ka -> 404 (existence leak nahi)
 *  - Client ne branchId bheja (create/filter): institute ka nahi -> 404, scope ke bahar -> 403
 */
export function branchIdsWhere(ctx: AccessContext): { in: string[] } | undefined {
  return ctx.branchScope === 'all' ? undefined : { in: [...ctx.branchScope] };
}

export function inScope(ctx: AccessContext, branchId: string | null | undefined): boolean {
  if (!branchId) return ctx.branchScope === 'all';
  return ctx.branchScope === 'all' || ctx.branchScope.includes(branchId);
}

export function branchScopeDenied(): ApiError {
  return new ApiError(
    HttpStatus.FORBIDDEN,
    'BRANCH_SCOPE_DENIED',
    'You do not have access to this branch',
  );
}

/** Request mein aaya branchId: pehle institute check (404), phir scope (403). */
export function assertBranchInScope(
  ctx: AccessContext,
  branch: { id: string; instituteId: string } | null,
): asserts branch is { id: string; instituteId: string } {
  if (!branch || branch.instituteId !== ctx.instituteId)
    throw ApiError.notFound('Branch not found');
  if (!inScope(ctx, branch.id)) throw branchScopeDenied();
}
