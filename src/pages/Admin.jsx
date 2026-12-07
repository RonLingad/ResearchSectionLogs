
import "./AdminControl.css";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

import Purpose from "./Purpose";
import LibraryCardLostRequest from "./LibraryCardLostRequest";
import UsageData from "./UsageData";
import RecordsData from "./RecordsData";

const ADMIN_USERNAME = "libraryadmin";
const ADMIN_PASSWORD = "localhost";
const ITEMS_PER_PAGE = 15;

// ==========================================
// FORMAT UID
// ==========================================

function formatUID(value) {
  if (value === null || value === undefined || value === "") {
    return "N/A";
  }

  return String(value).trim().toUpperCase();
}

function normalizeUID(value) {
  return String(value || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
}

// ==========================================
// FORMAT GRADE
// ==========================================

function cleanGrade(value) {
  if (!value) return "N/A";

  return String(value)
    .replace(/[.,;:'"`!?()[\]{}<>/\\|@#$%^&*_+=~`-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

// ==========================================
// ADMIN CONTROL
// ==========================================

export default function AdminControl() {
  // LOGIN
  const [isLoggedIn, setIsLoggedIn] = useState(
    sessionStorage.getItem("libraryAdminLoggedIn") === "true"
  );

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  function handleLogin(e) {
    e.preventDefault();

    if (
      username === ADMIN_USERNAME &&
      password === ADMIN_PASSWORD
    ) {
      sessionStorage.setItem("libraryAdminLoggedIn", "true");
      setIsLoggedIn(true);
      setUsername("");
      setPassword("");
      setLoginError("");
    } else {
      setLoginError(
        "Our system is temporarily unavailable as we undergo maintenance and transition to a localhost environment to enhance data security, improve system stability, and ensure better protection of information."
      );
    }
  }

  function handleLogout() {
    sessionStorage.removeItem("libraryAdminLoggedIn");
    setIsLoggedIn(false);
    setUsername("");
    setPassword("");
    setLoginError("");
  }

  // ACTIVE PAGE
  const [activePage, setActivePage] = useState("records");

  // DATA
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  // FILTERS
  const [search, setSearch] = useState("");
  const [gradeFilter, setGradeFilter] = useState("All");
  const [monthFilter, setMonthFilter] = useState("All");
  const [yearFilter, setYearFilter] = useState("All");

  // PAGINATION
  const [currentPage, setCurrentPage] = useState(1);

  // ==========================================
  // FETCH RECORDS
  // ==========================================

  useEffect(() => {
    if (isLoggedIn) {
      fetchLogs();
    }
  }, [isLoggedIn]);

  async function fetchLogs() {
    try {
      setLoading(true);

      const pageSize = 1000;
      let from = 0;
      let allLogs = [];

      while (true) {
        const { data, error } = await supabase
          .from("logs")
          .select("*")
          .order("session_in", { ascending: false })
          .range(from, from + pageSize - 1);

        if (error) throw error;

        allLogs = allLogs.concat(data || []);

        if (!data || data.length < pageSize) break;

        from += pageSize;
      }

      setLogs(allLogs);
    } catch (error) {
      console.error("Error fetching records:", error);
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }

  // ==========================================
  // AVAILABLE YEARS
  // ==========================================

  const availableYears = useMemo(() => {
    const years = new Set();

    logs.forEach((log) => {
      const date = new Date(log.session_in || log.created_at);

      if (!isNaN(date.getTime())) {
        years.add(date.getFullYear());
      }
    });

    return Array.from(years).sort((a, b) => b - a);
  }, [logs]);

  // ==========================================
  // FILTER RECORDS
  // ==========================================

  const filteredLogs = useMemo(() => {
    const searchText = normalizeUID(search);

    return logs.filter((log) => {
      const uid = normalizeUID(log.fullname);
      const matchesSearch = uid.includes(searchText);

      const matchesGrade =
        gradeFilter === "All" ||
        String(log.grade || "").toLowerCase() ===
          gradeFilter.toLowerCase();

      const dateValue = log.session_in || log.created_at;

      let matchesMonth = true;
      let matchesYear = true;

      if (dateValue) {
        const date = new Date(dateValue);

        if (isNaN(date.getTime())) return false;

        if (monthFilter !== "All") {
          matchesMonth = date.getMonth() + 1 === Number(monthFilter);
        }

        if (yearFilter !== "All") {
          matchesYear = date.getFullYear() === Number(yearFilter);
        }
      } else if (monthFilter !== "All" || yearFilter !== "All") {
        return false;
      }

      return (
        matchesSearch &&
        matchesGrade &&
        matchesMonth &&
        matchesYear
      );
    });
  }, [logs, search, gradeFilter, monthFilter, yearFilter]);

  // ==========================================
  // PAGINATION
  // ==========================================

  const totalPages =
    Math.ceil(filteredLogs.length / ITEMS_PER_PAGE) || 1;

  const currentTableData = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;

    return filteredLogs.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredLogs, currentPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  function changePage(page) {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  }

  function updateFilter(setter, value) {
    setter(value);
    setCurrentPage(1);
  }

  function resetFilters() {
    setSearch("");
    setGradeFilter("All");
    setMonthFilter("All");
    setYearFilter("All");
    setCurrentPage(1);
  }

  // ==========================================
  // ANALYTICS
  // ==========================================

  const analytics = useMemo(() => {
    const today = new Date();
    let todayCount = 0;
    let monthCount = 0;
    const hourlyUsage = {};

    logs.forEach((log) => {
      const dateValue = log.session_in || log.created_at;
      if (!dateValue) return;

      const date = new Date(dateValue);
      if (isNaN(date.getTime())) return;

      if (date.toDateString() === today.toDateString()) {
        todayCount++;
      }

      if (
        date.getMonth() === today.getMonth() &&
        date.getFullYear() === today.getFullYear()
      ) {
        monthCount++;
      }

      const hour = date.getHours();
      hourlyUsage[hour] = (hourlyUsage[hour] || 0) + 1;
    });

    let peakHour = null;
    let peakCount = 0;

    Object.entries(hourlyUsage).forEach(([hour, count]) => {
      if (count > peakCount) {
        peakHour = Number(hour);
        peakCount = count;
      }
    });

    let peakText = "N/A";

    if (peakHour !== null) {
      const endHour = (peakHour + 1) % 24;

      const formatHour = (hour) => {
        const displayHour = hour % 12 || 12;
        const period = hour >= 12 ? "PM" : "AM";
        return `${displayHour}:00 ${period}`;
      };

      peakText = `${formatHour(peakHour)} - ${formatHour(endHour)}`;
    }

    return {
      total: logs.length,
      today: todayCount,
      month: monthCount,
      filtered: filteredLogs.length,
      peakText,
      peakCount,
    };
  }, [logs, filteredLogs]);

  // ==========================================
  // DATE AND TIME FORMATTING
  // ==========================================

  function formatDate(value) {
    if (!value) return "-";

    const date = new Date(value);
    if (isNaN(date.getTime())) return "-";

    return date.toLocaleDateString("en-PH", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  function formatTime(value) {
    if (!value) return "-";

    const date = new Date(value);
    if (isNaN(date.getTime())) return "-";

    return date.toLocaleTimeString("en-PH", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  }

  // ==========================================
  // EXCEL EXPORT
  // ==========================================

  function exportExcel() {
    if (filteredLogs.length === 0) {
      alert("No data available to export.");
      return;
    }

    const data = filteredLogs.map((log) => {
      const sessionIn = log.session_in || log.created_at;

      return {
        UID: formatUID(log.fullname),
        Grade: cleanGrade(log.grade),
        Date: formatDate(sessionIn),
        "Session In": formatTime(sessionIn),
        "Session Out": formatTime(log.session_out),
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(
      workbook,
      worksheet,
      "Usage Logs"
    );

    XLSX.writeFile(workbook, "Internet_Research_Logs.xlsx");
  }

  // ==========================================
  // PDF EXPORT
  // ==========================================

  function exportPDF() {
    if (filteredLogs.length === 0) {
      alert("No data available to export.");
      return;
    }

    const doc = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "letter",
      compress: true,
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 16;

    const monthNames = [
      "January", "February", "March", "April",
      "May", "June", "July", "August",
      "September", "October", "November", "December",
    ];

    const selectedMonth =
      monthFilter === "All"
        ? "All Months"
        : monthNames[Number(monthFilter) - 1];

    const selectedYear =
      yearFilter === "All" ? "All Years" : yearFilter;

    const selectedGrade =
      gradeFilter === "All" ? "All Grades" : gradeFilter;

    // DATE RANGE
    const recordDates = filteredLogs
      .map((log) => log.session_in || log.created_at)
      .filter(Boolean)
      .map((value) => new Date(value))
      .filter((date) => !isNaN(date.getTime()))
      .sort((a, b) => a - b);

    const dateRange =
      recordDates.length > 0
        ? `${recordDates[0].toLocaleDateString("en-PH", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })} - ${recordDates[
            recordDates.length - 1
          ].toLocaleDateString("en-PH", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}`
        : "No date available";

    const exportDate = new Date().toLocaleString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    // ==========================================
    // FIRST PAGE HEADER
    // ==========================================

    doc.setTextColor(30, 30, 30);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("Holy Family Academy", pageWidth / 2, 10, {
      align: "center",
    });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.text("Angeles City", pageWidth / 2, 15, {
      align: "center",
    });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(
      "INTERNET AND RESEARCH SECTION",
      pageWidth / 2,
      23,
      { align: "center" }
    );

    doc.setFontSize(10);
    doc.text(
      "REGISTERED COMPUTER USAGE RECORDS",
      pageWidth / 2,
      29,
      { align: "center" }
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(
      `Reporting Period: ${dateRange}`,
      pageWidth / 2,
      35,
      { align: "center" }
    );

    doc.setDrawColor(160, 160, 160);
    doc.setLineWidth(0.2);
    doc.line(margin, 40, pageWidth - margin, 40);

    // ==========================================
    // REPORT PARAMETERS
    // ==========================================

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(40, 40, 40);
    doc.text("RECORD PARAMETERS", margin, 46);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);

    doc.text(`Date Range: ${dateRange}`, margin, 51);
    doc.text(`Month: ${selectedMonth}`, 85, 51);
    doc.text(`Year: ${selectedYear}`, 145, 51);

    doc.text(`Grade: ${selectedGrade}`, margin, 56);
    doc.text(`Total Records: ${filteredLogs.length}`, 85, 56);
    doc.text(`Peak Usage: ${analytics.peakText}`, 145, 56);

    doc.setTextColor(110, 110, 110);
    doc.text(`Generated: ${exportDate}`, margin, 61);

    // ==========================================
    // TABLE DATA
    // ==========================================

    const tableData = filteredLogs.map((log, index) => {
      const sessionIn = log.session_in || log.created_at;

      return [
        index + 1,
        formatUID(log.fullname),
        cleanGrade(log.grade),
        formatDate(sessionIn),
        formatTime(sessionIn),
        formatTime(log.session_out),
      ];
    });

    // ==========================================
    // TABLE
    // ==========================================

    autoTable(doc, {
      // First page starts below the report header.
      // startY only controls the initial table position.
      startY: 67,

      head: [[
        "No.",
        "UID",
        "Grade",
        "Date",
        "Session In",
        "Session Out",
      ]],

      body: tableData,
      theme: "grid",

      // IMPORTANT:
      // Continuation pages use a smaller top margin.
      // This prevents excessive blank space on page 2 onwards.
      margin: {
        top: 12,
        left: margin,
        right: margin,
        bottom: 18,
      },

      styles: {
        font: "helvetica",
        fontSize: 7,
        cellPadding: 2,
        textColor: [0, 0, 0],
        lineColor: [180, 180, 180],
        lineWidth: 0.2,
        valign: "middle",
        overflow: "ellipsize",
        minCellHeight: 6,
      },

      headStyles: {
        fillColor: [235, 240, 245],
        textColor: [0, 0, 0],
        fontStyle: "bold",
        fontSize: 7,
        cellPadding: 2,
        lineColor: [130, 130, 130],
        lineWidth: 0.2,
        halign: "center",
      },

      alternateRowStyles: {
        fillColor: [248, 248, 248],
      },

      columnStyles: {
        0: { cellWidth: 10, halign: "center" },
        1: { cellWidth: 38, halign: "center", fontStyle: "bold" },
        2: { cellWidth: 25, halign: "center" },
        3: { cellWidth: 33, halign: "center" },
        4: { cellWidth: 31, halign: "center" },
        5: { cellWidth: 31, halign: "center" },
      },

      showHead: "everyPage",
      rowPageBreak: "avoid",

      // ==========================================
      // FOOTER ON EVERY PAGE
      // ==========================================

      didDrawPage: () => {
        const pageNumber =
          doc.internal.getCurrentPageInfo().pageNumber;

        doc.setDrawColor(180, 180, 180);
        doc.setLineWidth(0.2);

        doc.line(
          margin,
          pageHeight - 14,
          pageWidth - margin,
          pageHeight - 14
        );

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(100, 100, 100);

        doc.text(
          "Holy Family Academy | Grade School IMC",
          margin,
          pageHeight - 9
        );

        doc.text(
          `Page ${pageNumber} of ${doc.internal.getNumberOfPages()}`,
          pageWidth - margin,
          pageHeight - 9,
          { align: "right" }
        );
      },
    });

    // SAVE PDF
    doc.save("Internet_Research_Report.pdf");
  }

  // ==========================================
  // SIDEBAR MENU CLASS
  // ==========================================

  function menuClass(page) {
    return activePage === page
      ? "menu-item active"
      : "menu-item";
  }

  // ==========================================
  // LOGIN SCREEN
  // ==========================================

  if (!isLoggedIn) {
    return (
      <div className="admin-login-page">
        <div className="admin-login-card">
          <div className="admin-login-header">
            <h1>Library Admin</h1>
            <p>Internet & Research Section</p>
          </div>

          <form onSubmit={handleLogin}>
            <div className="admin-login-field">
              <label>Username</label>

              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                autoComplete="username"
                required
              />
            </div>

            <div className="admin-login-field">
              <label>Password</label>

              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoComplete="current-password"
                required
              />
            </div>

            {loginError && (
              <div className="admin-login-error">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              className="admin-login-button"
            >
              Login
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ==========================================
  // MAIN ADMIN PANEL
  // ==========================================

  return (
    <div className="admin-panel">
      <aside className="admin-sidebar">
        <div className="sidebar-brand">
          <h1>Admin Panel</h1>
          <span>Internet & Research</span>
        </div>

        <div className="side-peak">
          <span>Peak Usage</span>
          <strong>{analytics.peakText}</strong>
          <small>{analytics.peakCount} records</small>
        </div>

        <nav className="sidebar-menu">
          <button
            type="button"
            className={menuClass("records")}
            onClick={() => setActivePage("records")}
          >
            Records
          </button>

          <button
            type="button"
            className={menuClass("records-data")}
            onClick={() => setActivePage("records-data")}
          >
            Record Data
          </button>

          <button
            type="button"
            className={menuClass("usage")}
            onClick={() => setActivePage("usage")}
          >
            Usage
          </button>

          <button
            type="button"
            className={menuClass("usage-data")}
            onClick={() => setActivePage("usage-data")}
          >
            Usage Data
          </button>

          <button
            type="button"
            className={menuClass("library-card-lost")}
            onClick={() => setActivePage("library-card-lost")}
          >
            Library Card Lost Request
          </button>
        </nav>

        <div className="sidebar-analytics">
          <div className="menu-title">Analytics</div>

          <div className="side-stat">
            <span>Total</span>
            <strong>{analytics.total}</strong>
          </div>

          <div className="side-stat">
            <span>Today</span>
            <strong>{analytics.today}</strong>
          </div>

          <div className="side-stat">
            <span>This Month</span>
            <strong>{analytics.month}</strong>
          </div>

          <div className="side-stat">
            <span>Showing</span>
            <strong>{analytics.filtered}</strong>
          </div>
        </div>

        <div className="sidebar-logout">
          <button
            type="button"
            className="logout-button"
            onClick={handleLogout}
          >
            Log Out
          </button>
        </div>
      </aside>

      <main className="admin-content">
        {activePage === "records" && (
          <>
            <div className="top-bar">
              <div className="breadcrumb">
                Home <span>/</span> Records
              </div>

              <div className="result-count">
                Results <strong>{filteredLogs.length}</strong>
              </div>
            </div>

            <div className="control-bar">
              <div className="search-box">
                <input
                  type="text"
                  placeholder="Search UID"
                  value={search}
                  onChange={(e) =>
                    updateFilter(setSearch, e.target.value)
                  }
                />

                <button
                  type="button"
                  className="search-button"
                >
                  Search
                </button>
              </div>

              <select
                value={gradeFilter}
                onChange={(e) =>
                  updateFilter(setGradeFilter, e.target.value)
                }
              >
                <option value="All">All Grades</option>
                <option value="Grade 1">Grade 1</option>
                <option value="Grade 2">Grade 2</option>
                <option value="Grade 3">Grade 3</option>
                <option value="Grade 4">Grade 4</option>
                <option value="Grade 5">Grade 5</option>
                <option value="Grade 6">Grade 6</option>
                <option value="Teacher">Teacher</option>
                <option value="Non-Teaching Personnel">
                  Non-Teaching Personnel
                </option>
              </select>

              <select
                value={monthFilter}
                onChange={(e) =>
                  updateFilter(setMonthFilter, e.target.value)
                }
              >
                <option value="All">All Months</option>

                {[
                  "January",
                  "February",
                  "March",
                  "April",
                  "May",
                  "June",
                  "July",
                  "August",
                  "September",
                  "October",
                  "November",
                  "December",
                ].map((month, index) => (
                  <option key={month} value={index + 1}>
                    {month}
                  </option>
                ))}
              </select>

              <select
                value={yearFilter}
                onChange={(e) =>
                  updateFilter(setYearFilter, e.target.value)
                }
              >
                <option value="All">All Years</option>

                {availableYears.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="reset-button"
                onClick={resetFilters}
              >
                Reset
              </button>

              <div className="control-spacer" />

              <button
                type="button"
                className="action-button"
                onClick={fetchLogs}
                disabled={loading}
              >
                {loading ? "Loading..." : "Refresh"}
              </button>

              <button
                type="button"
                className="export-button excel"
                onClick={exportExcel}
              >
                Excel
              </button>

              <button
                type="button"
                className="export-button pdf"
                onClick={exportPDF}
              >
                PDF
              </button>
            </div>

            <div className="records-table">
              <table>
                <thead>
                  <tr>
                    <th className="number-column">#</th>
                    <th>UID</th>
                    <th>Grade</th>
                    <th>Date</th>
                    <th>Session In</th>
                    <th>Session Out</th>
                  </tr>
                </thead>

                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan="6" className="empty-row">
                        Loading records...
                      </td>
                    </tr>
                  ) : currentTableData.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="empty-row">
                        No records found.
                      </td>
                    </tr>
                  ) : (
                    currentTableData.map((log, index) => {
                      const sessionIn =
                        log.session_in || log.created_at;

                      return (
                        <tr
                          key={log.id || `${log.fullname}-${index}`}
                        >
                          <td className="number-column">
                            {(currentPage - 1) * ITEMS_PER_PAGE +
                              index +
                              1}
                          </td>

                          <td className="uid-cell">
                            {formatUID(log.fullname)}
                          </td>

                          <td>
                            <span className="grade-label">
                              {cleanGrade(log.grade)}
                            </span>
                          </td>

                          <td>{formatDate(sessionIn)}</td>

                          <td className="time-cell">
                            {formatTime(sessionIn)}
                          </td>

                          <td className="time-cell">
                            {formatTime(log.session_out)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="table-footer">
              <div className="pagination">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => changePage(currentPage - 1)}
                >
                  Previous
                </button>

                {Array.from(
                  { length: totalPages },
                  (_, index) => index + 1
                )
                  .slice(
                    Math.max(0, currentPage - 3),
                    Math.min(totalPages, currentPage + 2)
                  )
                  .map((page) => (
                    <button
                      key={page}
                      type="button"
                      className={
                        currentPage === page ? "active" : ""
                      }
                      onClick={() => changePage(page)}
                    >
                      {page}
                    </button>
                  ))}

                <button
                  type="button"
                  disabled={currentPage === totalPages}
                  onClick={() => changePage(currentPage + 1)}
                >
                  Next
                </button>
              </div>

              <div className="footer-results">
                Results{" "}
                <strong>
                  {filteredLogs.length === 0
                    ? 0
                    : (currentPage - 1) * ITEMS_PER_PAGE + 1}
                </strong>
                {" - "}
                <strong>
                  {Math.min(
                    currentPage * ITEMS_PER_PAGE,
                    filteredLogs.length
                  )}
                </strong>
                {" of "}
                <strong>{filteredLogs.length}</strong>
              </div>
            </div>
          </>
        )}

        {activePage === "usage" && (
          <div className="embedded-page">
            <Purpose />
          </div>
        )}

        {activePage === "library-card-lost" && (
          <div className="embedded-page">
            <LibraryCardLostRequest />
          </div>
        )}

        {activePage === "usage-data" && (
          <div className="embedded-page">
            <UsageData />
          </div>
        )}

        {activePage === "records-data" && (
          <div className="embedded-page">
            <RecordsData />
          </div>
        )}
      </main>
    </div>
  );
}
