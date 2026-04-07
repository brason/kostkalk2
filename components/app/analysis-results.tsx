"use client";

import { useState, useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { 
  Flame, 
  Dna, 
  Droplet, 
  Wheat, 
  Milk,
  CheckCircle2,
  AlertCircle,
  BarChart3,
  Info,
  HelpCircle,
  FileText,
  Search,
  CheckCircle,
  AlertTriangle,
  XCircle
} from "lucide-react";
import { 
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider
} from "@/components/ui/tooltip";
import { summarizeRowsForDisplay, estimateRowGrams } from "@/lib/analysis-summary";
import type { DietAnalysisResponse, DietAnalysisResolvedRow } from "@/lib/diet-analysis-types";

function statusIcon(status: DietAnalysisResolvedRow["resolution_status"]) {
  if (status === "matched") return <CheckCircle className="size-4 text-emerald-500" />;
  if (status === "review") return <AlertTriangle className="size-4 text-amber-500" />;
  return <XCircle className="size-4 text-destructive" />;
}

function statusLabel(status: DietAnalysisResolvedRow["resolution_status"]) {
  if (status === "matched") return "Matchet";
  if (status === "review") return "Kontroll";
  return "Uavklart";
}

function groupRows(rows: DietAnalysisResolvedRow[]) {
  return rows.reduce<Map<string, DietAnalysisResolvedRow[]>>((groups, row) => {
    const key = `Dag ${row.day} - ${row.meal}`;
    const current = groups.get(key) ?? [];
    current.push(row);
    groups.set(key, current);
    return groups;
  }, new Map());
}

export function AnalysisResults({ response }: { response: DietAnalysisResponse }) {
  const [rows, setRows] = useState<DietAnalysisResolvedRow[]>(response.rows);
  
  const totals = useMemo(() => summarizeRowsForDisplay(rows), [rows]);
  const groups = useMemo(() => Array.from(groupRows(rows).entries()), [rows]);

  const updateQuantity = (rowId: string, newQuantity: string) => {
    const num = parseFloat(newQuantity.replace(",", "."));
    if (isNaN(num)) return;

    setRows(prev => prev.map(row => 
      row.row_id === rowId ? { ...row, quantity: num } : row
    ));
  };

  return (
    <TooltipProvider>
      <div className="space-y-6">
        {/* Statistics Card */}
        <Card className="overflow-hidden shadow-sm">
          <CardHeader className="border-b bg-muted/20 pb-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  <BarChart3 className="size-5 text-primary" />
                  Næringsstatistikk
                </CardTitle>
                <CardDescription>
                  Estimert totalinnhold basert på identifiserte matvarer ({totals.estimatedRows}/{rows.length} rader).
                </CardDescription>
              </div>
              <div className="text-right">
                <div className="flex items-center justify-end gap-2 text-3xl font-bold tracking-tight text-primary">
                  <Flame className="size-6" />
                  {totals.kcal}
                  <span className="text-lg font-medium text-muted-foreground">kcal</span>
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="grid md:grid-cols-2">
              {/* Left Column: Macro Distribution */}
              <div className="space-y-8 p-6 lg:p-8">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                      Energifordeling (E%)
                    </h3>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info className="size-4 text-muted-foreground cursor-help" />
                      </TooltipTrigger>
                      <TooltipContent>
                        Andel av totale kalorier fra hvert makronæringsstoff.
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <div className="size-2 rounded-full bg-blue-500" />
                          <span className="font-medium">Protein</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold">{totals.enPercent.protein}%</span>
                          <span className="text-muted-foreground">({totals.protein}g)</span>
                        </div>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary/50">
                        <div className="h-full bg-blue-500 transition-all duration-500" style={{ width: `${totals.enPercent.protein}%` }} />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <div className="size-2 rounded-full bg-amber-500" />
                          <span className="font-medium">Karbohydrat</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold">{totals.enPercent.carbs}%</span>
                          <span className="text-muted-foreground">({totals.carbs}g)</span>
                        </div>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary/50">
                        <div className="h-full bg-amber-500 transition-all duration-500" style={{ width: `${totals.enPercent.carbs}%` }} />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <div className="size-2 rounded-full bg-rose-500" />
                          <span className="font-medium">Fett</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold">{totals.enPercent.fat}%</span>
                          <span className="text-muted-foreground">({totals.fat}g)</span>
                        </div>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary/50">
                        <div className="h-full bg-rose-500 transition-all duration-500" style={{ width: `${totals.enPercent.fat}%` }} />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex h-3 w-full overflow-hidden rounded-full shadow-inner">
                  <div className="bg-blue-500" style={{ width: `${totals.enPercent.protein}%` }} />
                  <div className="bg-amber-500" style={{ width: `${totals.enPercent.carbs}%` }} />
                  <div className="bg-rose-500" style={{ width: `${totals.enPercent.fat}%` }} />
                </div>
              </div>

              {/* Right Column: Other Stats & Quality */}
              <div className="flex flex-col border-t md:border-t-0 md:border-l">
                <div className="grid grid-cols-2 gap-px bg-border flex-1">
                  <div className="bg-background p-6">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
                      <Wheat className="size-4" />
                      <span>Fiber</span>
                    </div>
                    <p className="text-2xl font-bold">{totals.fiber}<span className="text-sm font-normal text-muted-foreground ml-1">g</span></p>
                  </div>
                  <div className="bg-background p-6">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
                      <Milk className="size-4" />
                      <span>Salt</span>
                    </div>
                    <p className="text-2xl font-bold">{totals.salt}<span className="text-sm font-normal text-muted-foreground ml-1">g</span></p>
                  </div>
                  <div className="bg-background p-6 border-t border-border">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
                      <Droplet className="size-4" />
                      <span>Vann</span>
                    </div>
                    <p className="text-2xl font-bold">{totals.water}<span className="text-sm font-normal text-muted-foreground ml-1">ml</span></p>
                  </div>
                  <div className="bg-background p-6 border-t border-border">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
                      <Dna className="size-4" />
                      <span>Auto-match</span>
                    </div>
                    <p className="text-2xl font-bold">
                      {Math.round((rows.filter(r => r.resolution_status === 'matched').length / rows.length) * 100)}%
                    </p>
                  </div>
                </div>

                <div className="bg-muted/10 p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Analysekvalitet</h4>
                    {response.debug.extraction_warnings.length === 0 && response.debug.normalization_warnings.length === 0 ? (
                      <div className="flex items-center gap-1 text-xs text-emerald-600 font-medium">
                        <CheckCircle2 className="size-3" />
                        Høy kvalitet
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 text-xs text-amber-600 font-medium">
                        <AlertCircle className="size-3" />
                        Trenger kontroll
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {response.debug.meal_count} måltidsblokker tolket til {rows.length} analyserbare rader. 
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Meal Tables */}
        {groups.map(([group, groupRows]) => (
          <Card key={group} className="shadow-sm">
            <CardHeader className="border-b py-3 px-6 bg-muted/10">
              <CardTitle className="text-base font-semibold">{group}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/5 hover:bg-muted/5">
                    <TableHead className="pl-6 w-[25%]">Matvare</TableHead>
                    <TableHead className="w-[18%]">Mengde</TableHead>
                    <TableHead className="text-right w-[8%]">kcal</TableHead>
                    <TableHead className="text-right w-[8%]">Prot.</TableHead>
                    <TableHead className="text-right w-[8%]">Karb.</TableHead>
                    <TableHead className="text-right w-[8%]">Fett</TableHead>
                    <TableHead className="text-right pr-6 w-[10%]">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groupRows.map((row) => {
                    const grams = estimateRowGrams(row);
                    const factor = grams !== null ? grams / 100 : 0;
                    const food = row.selected_food;

                    return (
                      <TableRow key={row.row_id} className="group transition-colors">
                        <TableCell className="pl-6 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm">
                              {row.selected_food_name || row.base_food}
                            </span>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-muted rounded text-muted-foreground">
                                  <FileText className="size-3.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent side="right" className="max-w-xs">
                                <div className="space-y-1.5 py-1">
                                  <div className="flex items-center gap-2 font-medium border-b pb-1 mb-1">
                                    <Search className="size-3" />
                                    <span>Opprinnelig notat</span>
                                  </div>
                                  <p className="text-xs italic text-muted-foreground">
                                    &quot;{row.mention_text}&quot;
                                  </p>
                                </div>
                              </TooltipContent>
                            </Tooltip>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2 min-w-0">
                            <Input
                              type="text"
                              value={row.quantity ?? ""}
                              onChange={(e) => updateQuantity(row.row_id, e.target.value)}
                              className="h-8 w-14 shrink-0 text-xs px-2 bg-transparent focus:bg-background transition-colors"
                            />
                            <div className="flex items-center gap-1 flex-1 min-w-0">
                              <span className="text-xs text-muted-foreground truncate" title={row.unit_text || row.unit || ""}>
                                {row.unit_text || row.unit || ""}
                              </span>
                              {grams !== null ? (
                                <span className="text-[10px] opacity-60 whitespace-nowrap">({Math.round(grams)}g)</span>
                              ) : row.quantity ? (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <AlertCircle className="size-3 text-amber-500 shrink-0 cursor-help" />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p className="text-xs">Klarte ikke å beregne vekt for denne enheten. Næringstall er utelatt.</p>
                                  </TooltipContent>
                                </Tooltip>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {food && grams !== null ? Math.round((Number(food.kcal) || 0) * factor) : "-"}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {food && grams !== null ? ((Number(food.protein) || 0) * factor).toFixed(1) : "-"}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {food && grams !== null ? ((Number(food.carbs) || 0) * factor).toFixed(1) : "-"}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {food && grams !== null ? ((Number(food.fat) || 0) * factor).toFixed(1) : "-"}
                        </TableCell>
                        <TableCell className="text-right pr-6">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <div className="flex justify-end cursor-help">
                                {statusIcon(row.resolution_status)}
                              </div>
                            </TooltipTrigger>
                            <TooltipContent align="end" className="p-3">
                              <div className="space-y-2">
                                <div className="flex items-center gap-2 font-bold border-b pb-1">
                                  {statusLabel(row.resolution_status)}
                                  <span className="font-normal text-muted-foreground text-xs">
                                    ({Math.round(row.resolver_confidence * 100)}%)
                                  </span>
                                </div>
                                <div className="text-xs space-y-1 text-muted-foreground">
                                  {row.review_reasons.map((reason, i) => (
                                    <div key={i} className="flex gap-2">
                                      <span className="shrink-0">•</span>
                                      <span>{reason}</span>
                                    </div>
                                  ))}
                                  {row.review_reasons.length === 0 && (
                                    <p>Identifisert med høy grad av sikkerhet.</p>
                                  )}
                                </div>
                              </div>
                            </TooltipContent>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ))}
      </div>
    </TooltipProvider>
  );
}
