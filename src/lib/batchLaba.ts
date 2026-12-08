import { CountryCode } from "@/generated/prisma/enums";

type Nullable<T> = T | null | undefined;

/**
 * Total potongan fee yang mengurangi laba batch (Fee Nyelem total + Fee Rekap).
 * Harus konsisten dengan `computeBatchCalculations` di batches.service:
 * - JP / INA  : feeNyelem tersimpan adalah nominal total batch.
 * - CH/KR/TH  : feeNyelem per pc (override per item bila ada) x pcs.
 */
export function computeLabaDeductions(params: {
	countryCode: CountryCode;
	feeNyelem: number;
	feeRekap: number;
	items: Array<{ pcs: number; feeNyelem: Nullable<number> }>;
}): number {
	const { countryCode, feeNyelem, feeRekap, items } = params;
	if (countryCode === CountryCode.JP || countryCode === CountryCode.INA) {
		return feeNyelem + feeRekap;
	}
	const feeNyelemTotal = items.reduce(
		(sum, item) => sum + (item.feeNyelem ?? feeNyelem) * (item.pcs || 1),
		0,
	);
	return feeNyelemTotal + feeRekap;
}

/**
 * Kalkulasi internal Owner (PRD v1.6 §6.3 / §6.6):
 * - Selisih Tax  = Tagihan PC - (Tagihan Freebies + Harga CO Shopee + Harga Tagihan WH)
 * - Laba Kotor   = Selisih Harga + Selisih Tax
 * - Laba Bersih  = Laba Kotor - Fee Nyelem - Fee Rekap
 *
 * Bila batch belum punya data tax sama sekali, Laba Bersih = Selisih Harga - fee
 * (sama seperti hasil `computeBatchCalculations`), selisihTax & labaKotor = null.
 */
export function computeTaxAndLaba(params: {
	selisihHarga: Nullable<number>;
	deductions: number;
	tagihanPc: Nullable<number>;
	tagihanFreebies: Nullable<number>;
	hargaCoShopee: Nullable<number>;
	hargaTagihanWh: Nullable<number>;
}) {
	const {
		selisihHarga,
		deductions,
		tagihanPc,
		tagihanFreebies,
		hargaCoShopee,
		hargaTagihanWh,
	} = params;

	const hasTaxData = [
		tagihanPc,
		tagihanFreebies,
		hargaCoShopee,
		hargaTagihanWh,
	].some((v) => v !== null && v !== undefined);

	const hasSelisihHarga = selisihHarga !== null && selisihHarga !== undefined;

	if (!hasTaxData) {
		return {
			hasTaxData,
			selisihTax: null,
			labaKotor: null,
			labaBersih: hasSelisihHarga ? selisihHarga - deductions : null,
		};
	}

	const selisihTax =
		(tagihanPc ?? 0) -
		((tagihanFreebies ?? 0) + (hargaCoShopee ?? 0) + (hargaTagihanWh ?? 0));
	const labaKotor = hasSelisihHarga ? selisihHarga + selisihTax : null;
	const labaBersih = labaKotor !== null ? labaKotor - deductions : null;

	return { hasTaxData, selisihTax, labaKotor, labaBersih };
}

export function toNumberOrNull(value: unknown): number | null {
	if (value === null || value === undefined) return null;
	const n = Number(value);
	return Number.isNaN(n) ? null : n;
}
