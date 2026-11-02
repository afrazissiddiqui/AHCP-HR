import { resolveBranchCode } from '../../../setup/gl-account-determination/gl-account-branch.options';

function normalizeBranchCode(location: string): string {
  return resolveBranchCode(location).replace(/^0+(?=\d)/, '');
}

export function computeSocialSecurityPunjab(
  minimumWage: number,
  grossSalary: number,
  location: string,
): number {
  if (grossSalary <= 0) {
    return 0;
  }
  const branchCode = normalizeBranchCode(location);
  if (['2', '3'].includes(branchCode) && grossSalary <= minimumWage * 1.4) {
    return minimumWage * 0.06;
  }
  return 0;
}

export function computeSocialSecurityKpk(
  minimumWage: number,
  grossSalary: number,
  location: string,
): number {
  if (grossSalary <= 0) {
    return 0;
  }
  const branchCode = normalizeBranchCode(location);
  if (branchCode === '1' && grossSalary <= minimumWage * 1.6) {
    return minimumWage * 0.06;
  }
  return 0;
}
