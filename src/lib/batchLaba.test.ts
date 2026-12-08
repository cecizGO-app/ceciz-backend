import { describe, expect, it } from "vitest";
import { CountryCode } from "@/generated/prisma/enums";
import { computeLabaDeductions, computeTaxAndLaba } from "./batchLaba.js";

describe("batchLaba helpers", () => {
	it("computes deductions for CH/KR/TH per item pcs with optional item override", () => {
		const deductions = computeLabaDeductions({
			countryCode: CountryCode.CH,
			feeNyelem: 2000,
			feeRekap: 6000,
			items: [
				{ pcs: 2, feeNyelem: null },
				{ pcs: 1, feeNyelem: 3000 },
			],
		});
		expect(deductions).toBe(2 * 2000 + 1 * 3000 + 6000);
	});

	it("computes deductions for JP/INA as flat batch feeNyelem + feeRekap", () => {
		const deductions = computeLabaDeductions({
			countryCode: CountryCode.INA,
			feeNyelem: 4000,
			feeRekap: 6000,
			items: [{ pcs: 10, feeNyelem: null }],
		});
		expect(deductions).toBe(10000);
	});

	it("computes selisihTax, labaKotor, labaBersih when tax data is present", () => {
		const result = computeTaxAndLaba({
			selisihHarga: 100000,
			deductions: 15000,
			tagihanPc: 80000,
			tagihanFreebies: 10000,
			hargaCoShopee: 20000,
			hargaTagihanWh: 30000,
		});
		expect(result).toEqual({
			hasTaxData: true,
			selisihTax: 20000,
			labaKotor: 120000,
			labaBersih: 105000,
		});
	});

	it("falls back to selisihHarga - deductions when no tax data exists", () => {
		const result = computeTaxAndLaba({
			selisihHarga: 100000,
			deductions: 15000,
			tagihanPc: null,
			tagihanFreebies: null,
			hargaCoShopee: null,
			hargaTagihanWh: null,
		});
		expect(result).toEqual({
			hasTaxData: false,
			selisihTax: null,
			labaKotor: null,
			labaBersih: 85000,
		});
	});
});
