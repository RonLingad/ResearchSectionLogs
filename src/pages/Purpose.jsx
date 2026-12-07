
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { Bar } from "react-chartjs-2";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Tooltip,
} from "chart.js";
import "./Purpose.css";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

const PURPOSE_CATEGORIES = [
  "Aralinks",
  "Online Research",
  "Epic Reading",
  "Reading",
  "Trivia Search",
  "Print",
  "Investigatory Project",
];

const PURPOSE_COLORS = {
  Aralinks: "#1565c0",
  "Online Research": "#16803c",
  "Epic Reading": "#7b1fa2",
  Reading: "#00838f",
  "Trivia Search": "#ef6c00",
  Print: "#d32f2f",
  "Investigatory Project": "#795548",
};

const ITEMS_PER_PAGE = 15;

const formatLocalDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const today = formatLocalDate(new Date());

const thirtyDaysAgo = new Date();
thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);

const parseDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const normalizePurpose = (purpose) => {
  const value = String(purpose || "").trim().toLowerCase();

  // Preserve the previous frontend category mapping.
  if (!value || value === "others") return "Aralinks";

  if (value === "research" || value === "online research") {
    return "Online Research";
  }

  return (
    PURPOSE_CATEGORIES.find(
      (category) => category.toLowerCase() === value
    ) || null
  );
};

const getPurposeList = (purposes) => {
  let list = [];

  if (Array.isArray(purposes)) {
    list = purposes;
  } else if (typeof purposes === "string") {
    list = purposes.split(",");
  }

  return [
    ...new Set(
      list.map(normalizePurpose).filter(Boolean)
    ),
  ];
};

const formatDateTime = (value) => {
  const date = parseDate(value);
  if (!date) return "—";

  return date.toLocaleString("en-PH", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

const formatDateLabel = (value) => {
  const date = parseDate(`${value}T12:00:00`);
  if (!date) return value;

  return date.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const formatPeriod = (start, end) => {
  if (!start || !end) return "Custom Date Range";

  return `${formatDateLabel(start)} – ${formatDateLabel(end)}`;
};

const formatUID = (value) => {
  if (!value) return "—";

  const cleaned = String(value)
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();

  return cleaned.match(/.{1,4}/g)?.join("-") || "—";
};

const getDateDifference = (start, end) => {
  const startDate = new Date(`${start}T00:00:00`);
  const endDate = new Date(`${end}T00:00:00`);

  return Math.round(
    (endDate - startDate) / (1000 * 60 * 60 * 24)
  ) + 1;
};

const getChartBuckets = (start, end) => {
  const difference = getDateDifference(start, end);

  // Daily graph for short reporting periods.
  if (difference <= 62) {
    const buckets = [];
    const current = new Date(`${start}T12:00:00`);
    const last = new Date(`${end}T12:00:00`);

    while (current <= last) {
      const key = formatLocalDate(current);

      buckets.push({
        key,
        label: current.toLocaleDateString("en-PH", {
          month: "short",
          day: "numeric",
        }),
      });

      current.setDate(current.getDate() + 1);
    }

    return buckets;
  }

  // Monthly graph for longer reporting periods.
  const buckets = [];
  const current = new Date(`${start}T12:00:00`);
  const last = new Date(`${end}T12:00:00`);

  current.setDate(1);
  last.setDate(1);

  while (current <= last) {
    const key = `${current.getFullYear()}-${String(
      current.getMonth() + 1
    ).padStart(2, "0")}`;

    buckets.push({
      key,
      label: current.toLocaleDateString("en-PH", {
        month: "short",
        year: "numeric",
      }),
    });

    current.setMonth(current.getMonth() + 1);
  }

  return buckets;
};

const getBucketKey = (value, monthly) => {
  const date = parseDate(value);
  if (!date) return null;

  if (monthly) {
    return `${date.getFullYear()}-${String(
      date.getMonth() + 1
    ).padStart(2, "0")}`;
  }

  return formatLocalDate(date);
};

const barValuePlugin = {
  id: "purposeValueLabels",

  afterDatasetsDraw(chart) {
    const dataset = chart.data.datasets[0];
    if (!dataset) return;

    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);

    meta.data.forEach((bar, index) => {
      const value = dataset.data[index];

      if (!value) return;

      ctx.save();
      ctx.fillStyle = "#000000";
      ctx.font = "bold 11px Arial";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(String(value), bar.x, bar.y - 6);
      ctx.restore();
    });
  },
};

export default function Purpose() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [excelExporting, setExcelExporting] = useState(false);

  const [selectedPurpose, setSelectedPurpose] = useState("Aralinks");

  const [startDate, setStartDate] = useState(
    formatLocalDate(thirtyDaysAgo)
  );

  const [endDate, setEndDate] = useState(today);

  const [currentPage, setCurrentPage] = useState(1);

  /* ==========================================
     FETCH RECORDS
  ========================================== */

  const fetchLogs = async () => {
    setLoading(true);

    try {
      const pageSize = 1000;
      let from = 0;
      let allLogs = [];

      while (true) {
        const { data, error } = await supabase
          .from("logs")
          .select(
            "fullname, grade, purposes, session_in, session_out"
          )
          .order("session_in", { ascending: false })
          .range(from, from + pageSize - 1);

        if (error) throw error;

        allLogs = allLogs.concat(data || []);

        if (!data || data.length < pageSize) break;

        from += pageSize;
      }

      setLogs(allLogs);
    } catch (error) {
      console.error("Error fetching purpose records:", error);
      setLogs([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  /* ==========================================
     DATE VALIDATION
  ========================================== */

  const invalidDateRange =
    !startDate ||
    !endDate ||
    startDate > endDate;

  /* ==========================================
     FILTER RECORDS BY DATE
  ========================================== */

  const dateFilteredLogs = useMemo(() => {
    if (invalidDateRange) return [];

    return logs.filter((log) => {
      const date = parseDate(log.session_in);
      if (!date) return false;

      const logDate = formatLocalDate(date);

      return logDate >= startDate && logDate <= endDate;
    });
  }, [logs, startDate, endDate, invalidDateRange]);

  /* ==========================================
     FILTER SELECTED PURPOSE
  ========================================== */

  const purposeFilteredLogs = useMemo(() => {
    return dateFilteredLogs.filter((log) =>
      getPurposeList(log.purposes).includes(selectedPurpose)
    );
  }, [dateFilteredLogs, selectedPurpose]);

  /* ==========================================
     GRAPH DATA
  ========================================== */

  const chartBuckets = useMemo(() => {
    if (invalidDateRange) return [];

    return getChartBuckets(startDate, endDate);
  }, [startDate, endDate, invalidDateRange]);

  const monthlyGrouping = useMemo(
    () => getDateDifference(startDate, endDate) > 62,
    [startDate, endDate]
  );

  const chartCounts = useMemo(() => {
    const counts = Object.fromEntries(
      chartBuckets.map((bucket) => [bucket.key, 0])
    );

    purposeFilteredLogs.forEach((log) => {
      const key = getBucketKey(
        log.session_in,
        monthlyGrouping
      );

      if (key && Object.prototype.hasOwnProperty.call(counts, key)) {
        counts[key] += 1;
      }
    });

    return counts;
  }, [chartBuckets, purposeFilteredLogs, monthlyGrouping]);

  const totalSelections = purposeFilteredLogs.length;

  const chartData = useMemo(
    () => ({
      labels: chartBuckets.map((bucket) => bucket.label),

      datasets: [
        {
          label: `${selectedPurpose} Usage`,
          data: chartBuckets.map(
            (bucket) => chartCounts[bucket.key] || 0
          ),
          backgroundColor: PURPOSE_COLORS[selectedPurpose],
          borderColor: PURPOSE_COLORS[selectedPurpose],
          borderWidth: 1,
          borderRadius: 4,
          barPercentage: 0.7,
          categoryPercentage: 0.8,
        },
      ],
    }),
    [
      chartBuckets,
      chartCounts,
      selectedPurpose,
    ]
  );

  const chartOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,

      layout: {
        padding: {
          top: 20,
          right: 15,
          left: 5,
          bottom: 5,
        },
      },

      plugins: {
        legend: {
          display: false,
        },

        title: {
          display: false,
        },

        tooltip: {
          callbacks: {
            label: (context) =>
              ` ${context.raw} ${
                context.raw === 1 ? "session" : "sessions"
              }`,
          },
        },
      },

      scales: {
        x: {
          grid: {
            display: false,
          },

          ticks: {
            color: "#000000",
            font: {
              size: 10,
            },
            maxRotation: 45,
            minRotation: 0,
            autoSkip: true,
            maxTicksLimit: 16,
          },
        },

        y: {
          beginAtZero: true,
          grace: "15%",

          ticks: {
            precision: 0,
            color: "#000000",
            font: {
              size: 10,
            },
          },

          grid: {
            color: "#e5e7eb",
          },
        },
      },
    }),
    []
  );

  /* ==========================================
     ANALYTICS
  ========================================== */

  const analytics = useMemo(() => {
    const totalSessions = dateFilteredLogs.length;

    const purposeSessions = totalSelections;

    const totalPurposeSelections = dateFilteredLogs.reduce(
      (sum, log) => sum + getPurposeList(log.purposes).length,
      0
    );

    const percentage = totalPurposeSelections
      ? Number(
          (
            (purposeSessions / totalPurposeSelections) *
            100
          ).toFixed(1)
        )
      : 0;

    return {
      totalSessions,
      purposeSessions,
      percentage,
      totalPurposeSelections,
    };
  }, [dateFilteredLogs, totalSelections]);

  /* ==========================================
     REPORTING PERIOD
  ========================================== */

  const periodLabel = useMemo(
    () => formatPeriod(startDate, endDate),
    [startDate, endDate]
  );

  const reportHeading = useMemo(
    () =>
      `FROM ${startDate} TO ${endDate}`,
    [startDate, endDate]
  );

  /* ==========================================
     CONCLUSION
  ========================================== */

  const summaryText = useMemo(() => {
    if (invalidDateRange) {
      return "Please select a valid reporting date range.";
    }

    if (totalSelections === 0) {
      return `No ${selectedPurpose} usage records were found from ${periodLabel}. Therefore, no usage trend for this purpose can be established during the selected reporting period.`;
    }

    const activeBuckets = chartBuckets.filter(
      (bucket) => chartCounts[bucket.key] > 0
    );

    const highestBucket = activeBuckets.reduce(
      (highest, bucket) =>
        !highest || chartCounts[bucket.key] > chartCounts[highest.key]
          ? bucket
          : highest,
      null
    );

    const lowestBucket = activeBuckets.reduce(
      (lowest, bucket) =>
        !lowest || chartCounts[bucket.key] < chartCounts[lowest.key]
          ? bucket
          : lowest,
      null
    );

    return (
      `For the reporting period ${periodLabel}, a total of ${totalSelections} ` +
      `${totalSelections === 1 ? "session was" : "sessions were"} recorded ` +
      `for ${selectedPurpose}. ` +
      `The highest recorded usage occurred during ${highestBucket.label}, ` +
      `with ${chartCounts[highestBucket.key]} ` +
      `${chartCounts[highestBucket.key] === 1 ? "session" : "sessions"}. ` +
      `Among the periods with recorded activity, ${lowestBucket.label} ` +
      `had the lowest usage, with ${chartCounts[lowestBucket.key]} ` +
      `${chartCounts[lowestBucket.key] === 1 ? "session" : "sessions"}. ` +
      `These results describe the recorded use of ${selectedPurpose} ` +
      `within the selected reporting period.`
    );
  }, [
    invalidDateRange,
    totalSelections,
    selectedPurpose,
    periodLabel,
    chartBuckets,
    chartCounts,
  ]);

  /* ==========================================
     PAGINATION
  ========================================== */

  const totalPages = Math.max(
    1,
    Math.ceil(dateFilteredLogs.length / ITEMS_PER_PAGE)
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [startDate, endDate]);

  useEffect(() => {
    setCurrentPage((page) =>
      Math.min(Math.max(page, 1), totalPages)
    );
  }, [totalPages]);

  const safeCurrentPage = Math.min(
    Math.max(currentPage, 1),
    totalPages
  );

  const paginatedLogs = useMemo(() => {
    const start = (safeCurrentPage - 1) * ITEMS_PER_PAGE;

    return dateFilteredLogs.slice(
      start,
      start + ITEMS_PER_PAGE
    );
  }, [dateFilteredLogs, safeCurrentPage]);

  const pageNumbers = useMemo(() => {
    const maxVisible = 5;

    let start = Math.max(1, safeCurrentPage - 2);
    let end = Math.min(totalPages, start + maxVisible - 1);

    start = Math.max(1, end - maxVisible + 1);

    return Array.from(
      { length: end - start + 1 },
      (_, index) => start + index
    );
  }, [safeCurrentPage, totalPages]);

  /* ==========================================
     EXCEL EXPORT
  ========================================== */

  const exportExcel = () => {
    try {
      setExcelExporting(true);

      const rows = dateFilteredLogs.map((log, index) => ({
        No: index + 1,
        Student: log.fullname || "—",
        Grade: log.grade || "—",
        Purpose: getPurposeList(log.purposes).join(", ") || "—",
        "Session In": formatDateTime(log.session_in),
        "Session Out": formatDateTime(log.session_out),
      }));

      const worksheet = XLSX.utils.json_to_sheet(rows);

      worksheet["!cols"] = [
        { wch: 7 },
        { wch: 28 },
        { wch: 18 },
        { wch: 35 },
        { wch: 24 },
        { wch: 24 },
      ];

      if (rows.length) {
        worksheet["!autofilter"] = {
          ref: XLSX.utils.encode_range({
            s: { r: 0, c: 0 },
            e: { r: rows.length, c: 5 },
          }),
        };
      }

      const workbook = XLSX.utils.book_new();

      XLSX.utils.book_append_sheet(
        workbook,
        worksheet,
        "Usage Records"
      );

      XLSX.writeFile(
        workbook,
        `Internet_Usage_${selectedPurpose.replace(/\s+/g, "_")}_${startDate}_to_${endDate}.xlsx`
      );
    } catch (error) {
      console.error("Excel export error:", error);

      window.alert(
        "Unable to export the Excel report. Please try again."
      );
    } finally {
      setExcelExporting(false);
    }
  };

  /* ==========================================
     PDF EXPORT
  ========================================== */

  const exportPDF = async () => {
    try {
      if (invalidDateRange) {
        window.alert("Please select a valid date range.");
        return;
      }

      setExporting(true);

      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "letter",
        compress: true,
      });

      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();

      const margin = 16;
      const contentWidth = pageWidth - margin * 2;
      const footerY = pageHeight - 9;
      const centerX = pageWidth / 2;

      const bodyFont = (size = 10) => {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(size);
        pdf.setTextColor(0, 0, 0);
      };

      const addFooter = (pageNumber, totalPages, showNumber = true) => {
        pdf.setDrawColor(180, 180, 180);
        pdf.setLineWidth(0.2);

        pdf.line(
          margin,
          pageHeight - 14,
          pageWidth - margin,
          pageHeight - 14
        );

        bodyFont(8);

        pdf.text(
          "Holy Family Academy | Grade School IMC",
          margin,
          footerY
        );

        if (showNumber) {
          pdf.text(
            `Page ${pageNumber} of ${totalPages}`,
            pageWidth - margin,
            footerY,
            { align: "right" }
          );
        }
      };

      /* HEADER */

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(12);

      pdf.text("Holy Family Academy", centerX, 9, {
        align: "center",
      });

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(11);

      pdf.text("Angeles City", centerX, 14, {
        align: "center",
      });

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(12);

      pdf.text(
        ["STATISTICAL REPORT ON INTERNET AND", "RESEARCH SECTION ACTIVITIES"],
        centerX,
        22,
        {
          align: "center",
          lineHeightFactor: 1.05,
        }
      );

      pdf.setFontSize(9);

      pdf.text(
        `PURPOSE USAGE: ${selectedPurpose.toUpperCase()}`,
        centerX,
        32,
        { align: "center" }
      );

      pdf.setFont("helvetica", "normal");

      pdf.text(
        `REPORTING PERIOD: ${reportHeading}`,
        centerX,
        37,
        { align: "center" }
      );

      pdf.setDrawColor(130, 130, 130);
      pdf.setLineWidth(0.3);

      pdf.line(margin, 42, pageWidth - margin, 42);

      let currentY = 49;

      /* GRAPH */

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);

      pdf.text(
        `${selectedPurpose} Usage Trend`,
        margin,
        currentY
      );

      currentY += 6;

      const plotLeft = margin + 12;
      const plotRight = pageWidth - margin - 3;
      const plotTop = currentY + 7;
      const plotBottom = currentY + 87;
      const plotHeight = plotBottom - plotTop;
      const plotWidth = plotRight - plotLeft;

      const values = chartBuckets.map(
        (bucket) => chartCounts[bucket.key] || 0
      );

      const maxValue = Math.max(...values, 1);
      const gridSteps = 4;
      const slotWidth = plotWidth / Math.max(values.length, 1);
      const barWidth = Math.max(
        0.8,
        Math.min(12, slotWidth * 0.58)
      );

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7);
      pdf.setTextColor(65, 65, 65);

      for (let step = 0; step <= gridSteps; step++) {
        const value = Math.round(
          (maxValue / gridSteps) * step
        );

        const y =
          plotBottom - (step / gridSteps) * plotHeight;

        pdf.setDrawColor(220, 220, 220);
        pdf.setLineWidth(0.2);

        pdf.line(plotLeft, y, plotRight, y);

        pdf.text(
          String(value),
          margin + 8,
          y + 1,
          { align: "right" }
        );
      }

      const hex = PURPOSE_COLORS[selectedPurpose] || "#6b7280";

      const red = parseInt(hex.slice(1, 3), 16);
      const green = parseInt(hex.slice(3, 5), 16);
      const blue = parseInt(hex.slice(5, 7), 16);

      chartBuckets.forEach((bucket, index) => {
        const value = values[index];

        const center =
          plotLeft + slotWidth * index + slotWidth / 2;

        const barHeight = (value / maxValue) * plotHeight;
        const barY = plotBottom - barHeight;

        if (value > 0) {
          pdf.setFillColor(red, green, blue);

          pdf.rect(
            center - barWidth / 2,
            barY,
            barWidth,
            barHeight,
            "F"
          );

          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(7);
          pdf.setTextColor(0, 0, 0);

          pdf.text(
            String(value),
            center,
            Math.max(plotTop - 2, barY - 2),
            { align: "center" }
          );
        }

        // Prevent crowded date labels on long reporting periods.
        const shouldShowLabel =
          chartBuckets.length <= 20 ||
          index % Math.ceil(chartBuckets.length / 20) === 0 ||
          index === chartBuckets.length - 1;

        if (shouldShowLabel) {
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(6);
          pdf.setTextColor(0, 0, 0);

          pdf.text(
            bucket.label,
            center,
            plotBottom + 5,
            { align: "center" }
          );
        }
      });

      pdf.setDrawColor(100, 100, 100);
      pdf.setLineWidth(0.3);

      pdf.line(
        plotLeft,
        plotBottom,
        plotRight,
        plotBottom
      );

      currentY += 104;

      /* SUMMARY */

      pdf.setDrawColor(175, 175, 175);
      pdf.setLineWidth(0.25);

      pdf.line(
        margin,
        currentY,
        pageWidth - margin,
        currentY
      );

      currentY += 6;

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);

      pdf.text(
        `Total ${selectedPurpose} Sessions`,
        margin,
        currentY
      );

      pdf.setFont("helvetica", "normal");

      pdf.text(
        String(totalSelections),
        pageWidth - margin,
        currentY,
        { align: "right" }
      );

      currentY += 6;

      pdf.text(
        "Total Registered Sessions",
        margin,
        currentY
      );

      pdf.text(
        String(analytics.totalSessions),
        pageWidth - margin,
        currentY,
        { align: "right" }
      );

      currentY += 10;

      /* CONCLUSION */

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);

      pdf.text("Conclusion", margin, currentY);

      currentY += 5;

      const signatureGap = 8;
      const signatureBlockHeight = 17;

      const availableHeight =
        pageHeight -
        22 -
        currentY -
        signatureGap -
        signatureBlockHeight;

      let conclusionFontSize = 9.5;
      let conclusionLineHeight = 4.4;
      let conclusionLines = [];

      while (conclusionFontSize >= 7) {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(conclusionFontSize);

        conclusionLines = pdf.splitTextToSize(
          summaryText,
          contentWidth
        );

        conclusionLineHeight = conclusionFontSize * 0.46;

        if (
          conclusionLines.length * conclusionLineHeight <=
          availableHeight
        ) {
          break;
        }

        conclusionFontSize -= 0.5;
      }

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(conclusionFontSize);
      pdf.setTextColor(0, 0, 0);

      conclusionLines.forEach((line) => {
        pdf.text(line, margin, currentY);
        currentY += conclusionLineHeight;
      });

      /* SIGNATORIES */

      currentY += signatureGap;

      const signatureLineWidth = 48;
      const columnWidth = contentWidth / 2;

      const leftX =
        margin + (columnWidth - signatureLineWidth) / 2;

      const rightX =
        margin +
        columnWidth +
        (columnWidth - signatureLineWidth) / 2;

      const leftCenter = leftX + signatureLineWidth / 2;
      const rightCenter = rightX + signatureLineWidth / 2;

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);

      pdf.text("Prepared By:", leftX, currentY);
      pdf.text("Reviewed By:", rightX, currentY);

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);

      pdf.text("Airon Lingad", leftCenter, currentY + 7, {
        align: "center",
      });

      pdf.text("Ms. Remedios Baking", rightCenter, currentY + 7, {
        align: "center",
      });

      pdf.setDrawColor(0, 0, 0);
      pdf.setLineWidth(0.25);

      pdf.line(
        leftX,
        currentY + 9,
        leftX + signatureLineWidth,
        currentY + 9
      );

      pdf.line(
        rightX,
        currentY + 9,
        rightX + signatureLineWidth,
        currentY + 9
      );

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);

      pdf.text("Library IT Staff", leftCenter, currentY + 13, {
        align: "center",
      });

      pdf.text("IMC Coordinator", rightCenter, currentY + 13, {
        align: "center",
      });

      addFooter(0, 0, false);

      /* REGISTERED USAGE RECORDS */

      pdf.addPage();

      const logRows = dateFilteredLogs.map((log, index) => [
        index + 1,
        log.fullname || "—",
        log.grade || "—",
        getPurposeList(log.purposes).join(", ") || "—",
        formatDateTime(log.session_in),
        formatDateTime(log.session_out),
      ]);

      autoTable(pdf, {
        startY: margin,

        margin: {
          left: margin,
          right: margin,
          top: margin,
          bottom: 18,
        },

        tableWidth: contentWidth,

        head: [[
          "No.",
          "Student Name",
          "Grade",
          "Purpose",
          "Session In",
          "Session Out",
        ]],

        body: logRows.length
          ? logRows
          : [["—", "No records found", "—", "—", "—", "—"]],

        theme: "grid",
        showHead: "everyPage",

        styles: {
          font: "helvetica",
          fontSize: 7,
          textColor: [0, 0, 0],
          lineColor: [180, 180, 180],
          lineWidth: 0.2,
          cellPadding: 2,
          valign: "middle",
          overflow: "linebreak",
          minCellHeight: 6,
        },

        headStyles: {
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          fontStyle: "bold",
          fontSize: 7,
          lineColor: [130, 130, 130],
          lineWidth: 0.25,
        },

        alternateRowStyles: {
          fillColor: [248, 248, 248],
        },

        columnStyles: {
          0: { cellWidth: 8, halign: "center" },
          1: { cellWidth: 35 },
          2: { cellWidth: 19 },
          3: { cellWidth: 38 },
          4: { cellWidth: 36 },
          5: { cellWidth: 36 },
        },

        didParseCell: (data) => {
          data.cell.styles.textColor = [0, 0, 0];

          if (data.section === "body") {
            data.cell.styles.fontStyle = "normal";
          }
        },

        rowPageBreak: "avoid",
        pageBreak: "auto",
      });

      const totalPdfPages = pdf.internal.getNumberOfPages();
      const totalTablePages = totalPdfPages - 1;

      for (let page = 2; page <= totalPdfPages; page++) {
        pdf.setPage(page);
        addFooter(page - 1, totalTablePages, true);
      }

      pdf.save(
        `Purpose_Report_${selectedPurpose.replace(/\s+/g, "_")}_${startDate}_to_${endDate}.pdf`
      );
    } catch (error) {
      console.error("PDF export error:", error);

      window.alert(
        error.message ||
        "Unable to export the PDF report. Please try again."
      );
    } finally {
      setExporting(false);
    }
  };

  /* ==========================================
     DATE SHORTCUTS
  ========================================== */

  const setDateRange = (days) => {
    const end = new Date();
    const start = new Date();

    start.setDate(start.getDate() - (days - 1));

    setStartDate(formatLocalDate(start));
    setEndDate(formatLocalDate(end));
  };

  const setCurrentMonth = () => {
    const now = new Date();

    const firstDay = new Date(
      now.getFullYear(),
      now.getMonth(),
      1
    );

    setStartDate(formatLocalDate(firstDay));
    setEndDate(formatLocalDate(now));
  };

  const setCurrentYear = () => {
    const now = new Date();

    const firstDay = new Date(now.getFullYear(), 0, 1);

    setStartDate(formatLocalDate(firstDay));
    setEndDate(formatLocalDate(now));
  };

  /* ==========================================
     USER INTERFACE
  ========================================== */

  return (
    <div className="usage-content">

      {/* HEADER */}

      <div className="usage-header">
        <div>
          <h1>Purpose Usage</h1>
          <p>
            Analyze internet and computer usage by purpose
            within a selected reporting period.
          </p>
        </div>

        <div className="usage-header-actions">

          <button
            type="button"
            className="usage-btn usage-btn-refresh"
            onClick={fetchLogs}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>

          <button
            type="button"
            className="usage-btn usage-btn-export"
            onClick={exportPDF}
            disabled={exporting || loading || invalidDateRange}
          >
            {exporting ? "Exporting..." : "Export PDF"}
          </button>

          <button
            type="button"
            className="usage-btn usage-btn-excel"
            onClick={exportExcel}
            disabled={excelExporting || loading || invalidDateRange}
          >
            {excelExporting ? "Exporting..." : "Export Excel"}
          </button>

        </div>
      </div>

      {/* FILTERS */}

      <section className="usage-section purpose-filter-section">

        <div className="usage-section-header">
          <div>
            <h2>Report Filters</h2>
            <p>
              Select a purpose and customize the reporting dates.
            </p>
          </div>
        </div>

        <div className="purpose-filter-grid">

          <div className="purpose-filter-field">
            <label htmlFor="purpose-select">
              Select Purpose
            </label>

            <select
              id="purpose-select"
              value={selectedPurpose}
              onChange={(event) =>
                setSelectedPurpose(event.target.value)
              }
            >
              {PURPOSE_CATEGORIES.map((purpose) => (
                <option key={purpose} value={purpose}>
                  {purpose}
                </option>
              ))}
            </select>
          </div>

          <div className="purpose-filter-field">
            <label htmlFor="purpose-start-date">
              Start Date
            </label>

            <input
              id="purpose-start-date"
              type="date"
              value={startDate}
              max={endDate || today}
              onChange={(event) =>
                setStartDate(event.target.value)
              }
            />
          </div>

          <div className="purpose-filter-field">
            <label htmlFor="purpose-end-date">
              End Date
            </label>

            <input
              id="purpose-end-date"
              type="date"
              value={endDate}
              min={startDate}
              max={today}
              onChange={(event) =>
                setEndDate(event.target.value)
              }
            />
          </div>

        </div>

        <div className="purpose-date-shortcuts">

          <span>Quick Select:</span>

          <button
            type="button"
            onClick={() => setDateRange(7)}
          >
            Last 7 Days
          </button>

          <button
            type="button"
            onClick={() => setDateRange(30)}
          >
            Last 30 Days
          </button>

          <button
            type="button"
            onClick={() => setCurrentMonth()}
          >
            This Month
          </button>

          <button
            type="button"
            onClick={() => setCurrentYear()}
          >
            This Year
          </button>

        </div>

        <div className="usage-period-display">
          <span>Reporting Period:</span>
          <strong>{periodLabel}</strong>
        </div>

        {invalidDateRange && (
          <p className="purpose-date-error">
            Please select a valid start date and end date.
          </p>
        )}

      </section>

      {/* SUMMARY CARDS */}

      <div className="usage-summary-grid">

        <div className="usage-stat-card">
          <span className="usage-stat-label">
            Selected Purpose
          </span>

          <span
            className="usage-stat-value usage-stat-purpose"
            style={{ color: PURPOSE_COLORS[selectedPurpose] }}
          >
            {selectedPurpose}
          </span>
        </div>

        <div className="usage-stat-card">
          <span className="usage-stat-label">
            Total Purpose Sessions
          </span>

          <span className="usage-stat-value">
            {loading ? "—" : analytics.purposeSessions}
          </span>
        </div>

        <div className="usage-stat-card">
          <span className="usage-stat-label">
            All Recorded Sessions
          </span>

          <span className="usage-stat-value">
            {loading ? "—" : analytics.totalSessions}
          </span>
        </div>

        <div className="usage-stat-card">
          <span className="usage-stat-label">
            Share of Purpose Selections
          </span>

          <span className="usage-stat-value">
            {loading ? "—" : `${analytics.percentage}%`}
          </span>
        </div>

      </div>

      {/* GRAPH */}

      <section className="usage-section usage-chart-section">

        <div className="usage-section-header">
          <div>
            <h2>
              {selectedPurpose} Usage Graph
            </h2>

            <p>
              {monthlyGrouping
                ? "Monthly usage trend"
                : "Daily usage trend"}
              {" "}for {periodLabel}
            </p>
          </div>

          <span
            className="purpose-chart-indicator"
            style={{
              backgroundColor: PURPOSE_COLORS[selectedPurpose],
            }}
          />
        </div>

        {loading ? (
          <div className="usage-empty-state">
            Loading usage data...
          </div>
        ) : invalidDateRange ? (
          <div className="usage-empty-state">
            Please select a valid reporting period.
          </div>
        ) : totalSelections === 0 ? (
          <div className="usage-empty-state">
            No {selectedPurpose} usage records found for {periodLabel}.
          </div>
        ) : (
          <div className="usage-chart-container">
            <Bar
              data={chartData}
              options={chartOptions}
              plugins={[barValuePlugin]}
            />
          </div>
        )}

      </section>

      {/* CONCLUSION */}

      <section className="usage-summary-box">

        <div className="usage-summary-box-header">
          <h2>Conclusion</h2>
        </div>

        <p>{loading ? "Generating report..." : summaryText}</p>

      </section>

      {/* REGISTERED LOGS */}

      <section className="usage-section">

        <div className="usage-section-header">
          <div>
            <h2>Registered Usage Logs</h2>

            <p>
              All individual computer and internet usage
              records within the selected date range.
            </p>
          </div>

          <span className="usage-record-count">
            {dateFilteredLogs.length}{" "}
            {dateFilteredLogs.length === 1 ? "record" : "records"}
          </span>
        </div>

        <div className="usage-table-wrapper">

          <table className="usage-table">

            <thead>
              <tr>
                <th>No.</th>
                <th>Student Name</th>
                <th>Grade</th>
                <th>Purpose</th>
                <th>Session In</th>
                <th>Session Out</th>
              </tr>
            </thead>

            <tbody>

              {loading ? (
                <tr>
                  <td colSpan="6" className="usage-table-message">
                    Loading records...
                  </td>
                </tr>
              ) : invalidDateRange ? (
                <tr>
                  <td colSpan="6" className="usage-table-message">
                    Invalid reporting date range.
                  </td>
                </tr>
              ) : paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan="6" className="usage-table-message">
                    No usage records found.
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((log, index) => (
                  <tr
                    key={`${log.session_in}-${index}`}
                  >
                    <td>
                      {(safeCurrentPage - 1) *
                        ITEMS_PER_PAGE +
                        index +
                        1}
                    </td>

                    <td>
                      {log.fullname || "—"}
                    </td>

                    <td>
                      {log.grade || "—"}
                    </td>

                    <td className="usage-purpose-cell">
                      {getPurposeList(log.purposes).join(", ") || "—"}
                    </td>

                    <td>
                      {formatDateTime(log.session_in)}
                    </td>

                    <td>
                      {formatDateTime(log.session_out)}
                    </td>
                  </tr>
                ))
              )}

            </tbody>

          </table>

        </div>

        {/* PAGINATION */}

        {!loading &&
          !invalidDateRange &&
          dateFilteredLogs.length > ITEMS_PER_PAGE && (
            <div className="usage-pagination">

              <button
                type="button"
                onClick={() =>
                  setCurrentPage((page) => Math.max(1, page - 1))
                }
                disabled={safeCurrentPage === 1}
              >
                Previous
              </button>

              {pageNumbers[0] > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(1)}
                  >
                    1
                  </button>

                  {pageNumbers[0] > 2 && <span>…</span>}
                </>
              )}

              {pageNumbers.map((page) => (
                <button
                  type="button"
                  key={page}
                  className={
                    safeCurrentPage === page ? "active" : ""
                  }
                  onClick={() => setCurrentPage(page)}
                  aria-current={
                    safeCurrentPage === page ? "page" : undefined
                  }
                >
                  {page}
                </button>
              ))}

              {pageNumbers[pageNumbers.length - 1] < totalPages && (
                <>
                  {pageNumbers[pageNumbers.length - 1] <
                    totalPages - 1 && <span>…</span>}

                  <button
                    type="button"
                    onClick={() => setCurrentPage(totalPages)}
                  >
                    {totalPages}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() =>
                  setCurrentPage((page) =>
                    Math.min(totalPages, page + 1)
                  )
                }
                disabled={safeCurrentPage === totalPages}
              >
                Next
              </button>

            </div>
          )}

      </section>

    </div>
  );
}
