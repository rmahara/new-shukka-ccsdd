'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BinRow } from '@/domain/master/bin';
import { masterMessages } from '@/domain/master/messages';
import { applyMix, type MixApplyBin, type MixApplyOutput } from '@/domain/master/mix-apply';
import {
  DEFAULT_VOLUME_FACTOR,
  mixHeaderSchema,
  type MixHeaderRow,
  type MixRegisterOutcome,
} from '@/domain/master/mix-header';
import { isUnchangedFromStored } from '@/domain/master/mix-reflect-check';
import {
  validateMixRows,
  type MixRowInput,
  type MixRowStored,
  type ValidMixRow,
} from '@/domain/master/mix-rows';
import { toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import type { AppError, FieldErrors, Result } from '@/domain/result';
import { toFieldErrors } from '@/domain/validation';
import { ConfirmDialog, type ConfirmAnswer } from '../ConfirmDialog';
import { Editor, type EditorColumn, type EditorFieldsContext } from '../Editor';
import { FieldError, fieldErrorProps } from '../FieldError';
import styles from './MixEditor.module.css';
import { MixAmountsTable, formatStoredAmount, type MixAmountField } from './MixAmountsTable';

export interface MixEditorProps {
  readonly rows: readonly MixHeaderRow[];
  /** 配合番号 → 保存済みのビン行。 */
  readonly details: Readonly<Record<string, readonly MixRowStored[]>>;
  /** ビンの一覧。使用中のビンだけを表に出す。 */
  readonly bins: readonly BinRow[];
  readonly register: (fd: FormData) => Promise<Result<MixRegisterOutcome>>;
  readonly remove: (fd: FormData) => Promise<Result<null>>;
  readonly onClose: () => void;
}

/** 入力欄の値。数値の項目も未入力を表せるよう文字列で持つ。 */
interface MixForm {
  readonly mixNo: string;
  readonly nominalName: string;
  readonly nominalStrength: string;
  readonly slumpCm: string;
  readonly maxAggregateMm: string;
  readonly cementType: string;
  readonly volumeFactor: string;
  readonly fineAggregateRatio: string;
  readonly remarks: string;
  readonly rows: readonly MixRowInput[];
}

type HeaderFieldName = Exclude<keyof MixForm, 'rows'>;

interface HeaderFieldDef {
  readonly name: HeaderFieldName;
  readonly label: string;
  readonly isNumeric: boolean;
}

const HEADER_FIELDS: readonly HeaderFieldDef[] = [
  { name: 'mixNo', label: '配合番号', isNumeric: false },
  { name: 'nominalName', label: '呼び方', isNumeric: false },
  { name: 'nominalStrength', label: '呼び強度', isNumeric: true },
  { name: 'slumpCm', label: 'スランプ', isNumeric: true },
  { name: 'maxAggregateMm', label: '最大寸法', isNumeric: true },
  { name: 'cementType', label: 'セメントの種類', isNumeric: false },
  { name: 'volumeFactor', label: '容積割増', isNumeric: true },
  { name: 'fineAggregateRatio', label: '細骨材率', isNumeric: true },
  { name: 'remarks', label: '備考', isNumeric: false },
];

const KEY_FIELDS = ['mixNo'] as const;
const RATIO_TOTAL_PREFIX = 'ratioTotal.';
const AMOUNT_FIELDS = ['inputAmount', 'ratio', 'unitAmount'] as const;

const COLUMNS: readonly EditorColumn<MixForm>[] = [
  { label: '配合番号', render: (row) => row.mixNo },
  { label: '呼び方', render: (row) => row.nominalName },
];

const keyOf = (form: MixForm): string => form.mixNo.trim();

const activeBinsOf = (bins: readonly BinRow[]): readonly BinRow[] =>
  bins.filter((bin) => bin.isActive).sort((a, b) => a.binNo - b.binNo);

/** 画面に出すビンの名前。反映の確認で変わる行を示すのにも使う。 */
const binLabel = (bin: BinRow): string =>
  `ビン${bin.binNo} ${bin.materialName ?? bin.binSymbol ?? ''}`.trim();

const orEmpty = (value: string | number | null): string => (value === null ? '' : String(value));

/** 使用中のビンごとに行を作る。保存済みの行があればその値を表示用の文字列にする。 */
function toRowInputs(
  activeBins: readonly BinRow[],
  stored: readonly MixRowStored[],
): readonly MixRowInput[] {
  const storedByNo = new Map(stored.map((row) => [row.binNo, row]));
  return activeBins.map((bin) => {
    const row = storedByNo.get(bin.binNo);
    return {
      binNo: bin.binNo,
      inputAmount: formatStoredAmount(row?.inputAmount ?? null, bin.weighDecimals),
      ratio: orEmpty(row?.ratio ?? null),
      unitAmount: formatStoredAmount(row?.unitAmount ?? null, bin.weighDecimals),
    };
  });
}

function toForm(
  head: MixHeaderRow,
  stored: readonly MixRowStored[],
  activeBins: readonly BinRow[],
): MixForm {
  return {
    mixNo: head.mixNo,
    nominalName: orEmpty(head.nominalName),
    nominalStrength: orEmpty(head.nominalStrength),
    slumpCm: orEmpty(head.slumpCm),
    maxAggregateMm: orEmpty(head.maxAggregateMm),
    cementType: orEmpty(head.cementType),
    volumeFactor: orEmpty(head.volumeFactor),
    fineAggregateRatio: orEmpty(head.fineAggregateRatio),
    remarks: orEmpty(head.remarks),
    rows: toRowInputs(activeBins, stored),
  };
}

/** 入力値(未加工)から FormData を組む。サーバーが同じ検証と反映済みの確認をやり直す。 */
function toFormData(values: MixForm, mode: 'new' | 'update'): FormData {
  const fd = new FormData();
  for (const { name } of HEADER_FIELDS) fd.set(name, values[name]);
  fd.set('mode', mode);
  fd.set('rows', JSON.stringify(values.rows));
  return fd;
}

const fieldErrorsOf = (error: AppError): FieldErrors =>
  error.kind === 'validation' ? error.fieldErrors : {};

/** 検証済みの行から配合反映の入力を組む。行がないビンは比率・単位量とも null。 */
function toApplyBins(
  activeBins: readonly BinRow[],
  rows: readonly ValidMixRow[],
): readonly MixApplyBin[] {
  const rowByNo = new Map(rows.map((row) => [row.binNo, row]));
  return activeBins.map((bin) => ({
    binNo: bin.binNo,
    materialKind: bin.materialKind,
    weighDecimals: bin.weighDecimals,
    ratio: rowByNo.get(bin.binNo)?.ratio ?? null,
    inputAmount: rowByNo.get(bin.binNo)?.inputAmount ?? null,
  }));
}

/** 数値として等しいか。null 同士は等しい。 */
function isSameAmount(a: DecimalText | null, b: DecimalText | null): boolean {
  if (a === null || b === null) return a === b;
  return toDecimal(a).equals(toDecimal(b));
}

/** 反映で配合表単位量が変わる行(表示中の値とも入力単位量とも異なる行)のビン。 */
function changedBins(
  activeBins: readonly BinRow[],
  rows: readonly ValidMixRow[],
  output: MixApplyOutput,
): readonly BinRow[] {
  const rowByNo = new Map(rows.map((row) => [row.binNo, row]));
  return activeBins.filter((bin) => {
    const next = output.get(bin.binNo) ?? null;
    const row = rowByNo.get(bin.binNo);
    return (
      !isSameAmount(next, row?.unitAmount ?? null) && !isSameAmount(next, row?.inputAmount ?? null)
    );
  });
}

/** 反映の結果を表の行に書き込む(配合表単位量だけを置き換える)。 */
function withReflected(
  rows: readonly MixRowInput[],
  activeBins: readonly BinRow[],
  output: MixApplyOutput,
): readonly MixRowInput[] {
  const decimalsByNo = new Map(activeBins.map((bin) => [bin.binNo, bin.weighDecimals]));
  return rows.map((row) =>
    output.has(row.binNo)
      ? {
          ...row,
          unitAmount: formatStoredAmount(
            output.get(row.binNo) ?? null,
            decimalsByNo.get(row.binNo) ?? 0,
          ),
        }
      : row,
  );
}

/** 事前検証。ヘッダ・行・区分別の比率の誤りをまとめて返す(誤りがなければ空)。 */
function precheck(
  values: MixForm,
  stored: readonly MixRowStored[],
  activeBins: readonly BinRow[],
  allBins: readonly BinRow[],
): FieldErrors {
  const header = mixHeaderSchema.safeParse(values);
  const headerErrors = header.success ? {} : toFieldErrors(header.error);
  const rows = validateMixRows(allBins, stored, values.rows);
  if (!rows.ok) return { ...headerErrors, ...fieldErrorsOf(rows.error) };
  // 保存済みから変わっていなければ、サーバーも反映の確認を省く(9.6)。
  if (isUnchangedFromStored(stored, rows.value)) return headerErrors;
  const applied = applyMix(toApplyBins(activeBins, rows.value));
  return applied.ok ? headerErrors : { ...headerErrors, ...fieldErrorsOf(applied.error) };
}

/** 表示中の項目に結びつかないエラー(使用中でないビンの行、reflect など)だけを取り出す。 */
function unboundErrors(errors: FieldErrors, activeBins: readonly BinRow[]): readonly string[] {
  const bound = new Set<string>(HEADER_FIELDS.map((field) => field.name));
  for (const bin of activeBins) {
    for (const field of AMOUNT_FIELDS) bound.add(`${bin.binNo}.${field}`);
  }
  return Object.entries(errors)
    .filter(
      ([key, message]) => message !== '' && !bound.has(key) && !key.startsWith(RATIO_TOTAL_PREFIX),
    )
    .map(([, message]) => message);
}

interface MixFieldsProps {
  readonly context: EditorFieldsContext<MixForm>;
  readonly bins: readonly BinRow[];
  readonly stored: readonly MixRowStored[];
  readonly isBusy: boolean;
  readonly onSelectionChange: (mixNo: string | null) => void;
}

/** 反映ボタンの検証結果の誤り。取得元の fieldErrors が変わったら無効になる。 */
interface LocalErrors {
  readonly source: FieldErrors;
  readonly errors: FieldErrors;
}

/** 反映の確認(既定「いいえ」)を出し、すべての回答経路で解決する。 */
function useReflectConfirm() {
  const [message, setMessage] = useState<string | null>(null);
  const resolver = useRef<((answer: ConfirmAnswer) => void) | null>(null);
  const answer = useCallback((value: ConfirmAnswer) => {
    resolver.current?.(value);
    resolver.current = null;
    setMessage(null);
  }, []);
  const ask = useCallback(
    (text: string) =>
      new Promise<ConfirmAnswer>((resolve) => {
        resolver.current = resolve;
        setMessage(text);
      }),
    [],
  );
  // 画面が外れるときに待ちが残らないよう「いいえ」で解決する。
  useEffect(() => () => resolver.current?.('no'), []);
  return { message, ask, answer };
}

function MixFields({ context, bins, stored, isBusy, onSelectionChange }: MixFieldsProps) {
  const { values, fieldErrors, isKeyLocked, changeValue } = context;
  const activeBins = useMemo(() => activeBinsOf(bins), [bins]);
  const [local, setLocal] = useState<LocalErrors>({ source: fieldErrors, errors: {} });
  const confirm = useReflectConfirm();
  const isDisabled = isBusy || confirm.message !== null;
  const errors = local.source === fieldErrors ? { ...fieldErrors, ...local.errors } : fieldErrors;
  const mixNo = values.mixNo;

  // 更新の状態の配合番号を呼び出し側に知らせる(削除の確認に件数を入れるため)。
  useEffect(() => {
    onSelectionChange(isKeyLocked ? mixNo.trim() : null);
    return () => onSelectionChange(null);
  }, [isKeyLocked, mixNo, onSelectionChange]);

  const showLocal = (next: FieldErrors) => setLocal({ source: fieldErrors, errors: next });

  const onChangeCell = (binNo: number, field: MixAmountField, value: string) => {
    showLocal({});
    changeValue(
      'rows',
      values.rows.map((row) => (row.binNo === binNo ? { ...row, [field]: value } : row)),
    );
  };

  const onReflect = async () => {
    const valid = validateMixRows(bins, stored, values.rows);
    if (!valid.ok) return showLocal(fieldErrorsOf(valid.error));
    const applied = applyMix(toApplyBins(activeBins, valid.value));
    if (!applied.ok) return showLocal(fieldErrorsOf(applied.error));
    showLocal({});
    const changed = changedBins(activeBins, valid.value, applied.value);
    if (changed.length > 0) {
      const answer = await confirm.ask(masterMessages.reflectConfirm(changed.map(binLabel)));
      if (answer === 'no') return;
    }
    changeValue('rows', withReflected(values.rows, activeBins, applied.value));
  };

  return (
    <>
      {HEADER_FIELDS.map(({ name, label, isNumeric }) => (
        <div key={name} className={styles.field}>
          <label htmlFor={`mix-${name}`}>{label}</label>
          <input
            id={`mix-${name}`}
            name={name}
            type="text"
            inputMode={isNumeric ? 'decimal' : undefined}
            value={values[name]}
            readOnly={isKeyLocked && name === 'mixNo'}
            disabled={isDisabled}
            onChange={(event) => changeValue(name, event.target.value)}
            {...fieldErrorProps(name, errors)}
          />
          <FieldError name={name} errors={errors} />
        </div>
      ))}
      <div className={styles.reflectBar}>
        <button type="button" disabled={isDisabled} onClick={() => void onReflect()}>
          反映
        </button>
      </div>
      <MixAmountsTable
        bins={bins}
        rows={values.rows}
        errors={errors}
        onChange={onChangeCell}
        disabled={isDisabled}
      />
      <ul className={styles.generalErrors}>
        {unboundErrors(errors, activeBins).map((message) => (
          <li key={message} role="alert" className={styles.generalError}>
            {message}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={confirm.message !== null}
        message={confirm.message ?? ''}
        defaultChoice="no"
        onAnswer={confirm.answer}
      />
    </>
  );
}

/**
 * 配合の編集画面。共通の Editor に配合ヘッダとビンごとの表を載せる。
 * 登録前に domain の検証をかけ、「反映」で配合表単位量を再計算する(変わる行は確認、既定「いいえ」)。
 * 反映済みかどうかの最終判定はサーバーが行う(9.4)。
 */
export function MixEditor({ rows, details, bins, register, remove, onClose }: MixEditorProps) {
  const activeBins = useMemo(() => activeBinsOf(bins), [bins]);
  const formRows = useMemo(
    () => rows.map((head) => toForm(head, details[head.mixNo] ?? [], activeBins)),
    [rows, details, activeBins],
  );
  const [isRegistering, setIsRegistering] = useState(false);
  const [selectedMixNo, setSelectedMixNo] = useState<string | null>(null);

  const initialValues = useCallback(
    (): MixForm => ({
      mixNo: '',
      nominalName: '',
      nominalStrength: '',
      slumpCm: '',
      maxAggregateMm: '',
      cementType: '',
      volumeFactor: DEFAULT_VOLUME_FACTOR,
      fineAggregateRatio: '',
      remarks: '',
      rows: toRowInputs(activeBins, []),
    }),
    [activeBins],
  );

  const onRegister = useCallback(
    async (values: MixForm, mode: 'new' | 'update'): Promise<Result<unknown>> => {
      const stored = mode === 'update' ? (details[keyOf(values)] ?? []) : [];
      const fieldErrors = precheck(values, stored, activeBins, bins);
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, error: { kind: 'validation', fieldErrors } };
      }
      setIsRegistering(true);
      try {
        return await register(toFormData(values, mode));
      } finally {
        setIsRegistering(false);
      }
    },
    [details, activeBins, bins, register],
  );
  const onDelete = useCallback(
    (mixNo: string) => {
      const fd = new FormData();
      fd.set('mixNo', mixNo);
      return remove(fd);
    },
    [remove],
  );

  const renderFields = useCallback(
    (context: EditorFieldsContext<MixForm>) => (
      <MixFields
        context={context}
        bins={bins}
        stored={context.isKeyLocked ? (details[keyOf(context.values)] ?? []) : []}
        isBusy={isRegistering}
        onSelectionChange={setSelectedMixNo}
      />
    ),
    [bins, details, isRegistering],
  );

  const unitCount = (details[selectedMixNo ?? ''] ?? []).filter(
    (row) => row.unitAmount !== null,
  ).length;

  return (
    <Editor<string, MixForm>
      rows={formRows}
      keyOf={keyOf}
      initialValues={initialValues}
      onRegister={onRegister}
      onDelete={onDelete}
      keyFields={KEY_FIELDS}
      columns={COLUMNS}
      renderFields={renderFields}
      confirmMessages={{ delete: masterMessages.mixDeleteConfirm(unitCount) }}
      onClose={onClose}
    />
  );
}
