
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import "./LibraryCardLostRequest.css";

const REQUESTS = "library_card_requests";
const REMITTANCES = "library_card_remittances";
const FEE = 12;

const GRADES = [
  "Grade 1", "Grade 2", "Grade 3",
  "Grade 4", "Grade 5", "Grade 6",
];

const money = (amount) =>
  `₱${Number(amount || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const shortDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-PH", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "—";

const fullDate = (value) =>
  value
    ? new Date(value).toLocaleString("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";

// Older records with status "Claimed" are treated as printed records.
// Payment and claiming are determined independently by their timestamps.
const isPrinted = (record) =>
  record.status === "Printed" || record.status === "Claimed";

const isComplete = (record) =>
  isPrinted(record) && Boolean(record.paid_at) && Boolean(record.claimed_at);

export default function LibraryCardLostRequest() {
  const [requests, setRequests] = useState([]);
  const [remittances, setRemittances] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [activeTab, setActiveTab] = useState("pending");
  const [search, setSearch] = useState("");
  const [reportSearch, setReportSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [fullName, setFullName] = useState("");
  const [grade, setGrade] = useState("");
  const [section, setSection] = useState("");

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [receiptRecords, setReceiptRecords] = useState([]);
  const [receiptLoading, setReceiptLoading] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setError("");

    const [requestResult, remittanceResult] = await Promise.all([
      supabase
        .from(REQUESTS)
        .select("*")
        .order("created_at", { ascending: false }),

      supabase
        .from(REMITTANCES)
        .select("*")
        .order("remitted_at", { ascending: false }),
    ]);

    if (requestResult.error) {
      setError(requestResult.error.message);
    } else {
      setRequests(requestResult.data || []);
    }

    if (remittanceResult.error) {
      setError((previous) =>
        previous
          ? `${previous} | ${remittanceResult.error.message}`
          : remittanceResult.error.message
      );
    } else {
      setRemittances(remittanceResult.data || []);
    }

    setLoading(false);
  };

  const notify = (text) => {
    setNotice(text);
    setError("");
  };

  const fail = (text) => {
    setError(text);
    setNotice("");
  };

  const addRequest = async (event) => {
    event.preventDefault();

    if (!fullName.trim() || !grade || !section.trim()) {
      fail("Please complete the Full Name, Grade, and Section.");
      return;
    }

    setSaving(true);
    setNotice("");
    setError("");

    const { error: insertError } = await supabase.from(REQUESTS).insert({
      full_name: fullName.trim(),
      grade,
      section: section.trim(),
      status: "Pending",
      amount: FEE,
      paid_at: null,
      claimed_at: null,
      remittance_id: null,
    });

    setSaving(false);

    if (insertError) {
      fail(insertError.message);
      return;
    }

    setFullName("");
    setGrade("");
    setSection("");
    notify("New request added to Pending Requests.");
    await fetchData();
  };

  const updateRequest = async (record, updates, successText) => {
    setNotice("");
    setError("");

    const { error: updateError } = await supabase
      .from(REQUESTS)
      .update(updates)
      .eq("id", record.id);

    if (updateError) {
      fail(updateError.message);
      return;
    }

    notify(successText);
    await fetchData();
  };

  // Payment can be recorded whether the request is pending or printed.
  const markPaid = async (record) => {
    if (record.paid_at) return;

    await updateRequest(
      record,
      { paid_at: new Date().toISOString() },
      `${record.full_name} has been marked as paid.`
    );
  };

  // Only pending requests can be printed from the first table.
  const markPrinted = async (record) => {
    const confirmed = window.confirm(
      `Mark ${record.full_name}'s library card as printed?`
    );

    if (!confirmed) return;

    await updateRequest(
      record,
      { status: "Printed" },
      "Request moved to Printed – Ready to Claim."
    );
  };

  const markClaimed = async (record) => {
    if (record.claimed_at) return;

    await updateRequest(
      record,
      { claimed_at: new Date().toISOString() },
      `${record.full_name} has been marked as claimed.`
    );
  };

  const filtered = (list) => {
    const term = search.trim().toLowerCase();
    if (!term) return list;

    return list.filter((record) =>
      [record.full_name, record.grade, record.section]
        .some((value) => String(value || "").toLowerCase().includes(term))
    );
  };

  // TABLE 1: Newly requested cards that have not yet been printed.
  const pendingRecords = useMemo(
    () => filtered(requests.filter((record) => !isPrinted(record))),
    [requests, search]
  );

  // TABLE 2: Printed cards waiting for payment, claiming, or both.
  const readyRecords = useMemo(
    () =>
      filtered(
        requests.filter(
          (record) => isPrinted(record) && !isComplete(record)
        )
      ),
    [requests, search]
  );

  // TABLE 3: Printed, paid, and claimed cards.
  const completedRecords = useMemo(
    () => filtered(requests.filter(isComplete)),
    [requests, search]
  );

  // All paid records, whether remitted or not.
  const allPaidRecords = useMemo(
    () => requests.filter((record) => Boolean(record.paid_at)),
    [requests]
  );

  const reportRecords = useMemo(() => {
    const term = reportSearch.trim().toLowerCase();

    return allPaidRecords.filter((record) => {
      const matchesSearch = [
        record.full_name,
        record.grade,
        record.section,
      ].some((value) => String(value || "").toLowerCase().includes(term));

      const date = record.paid_at
        ? new Date(record.paid_at).toISOString().slice(0, 10)
        : "";

      return (
        matchesSearch &&
        (!fromDate || date >= fromDate) &&
        (!toDate || date <= toDate)
      );
    });
  }, [allPaidRecords, reportSearch, fromDate, toDate]);

  const reportTotal = reportRecords.reduce(
    (total, record) => total + Number(record.amount || FEE),
    0
  );

  // Remit only paid records that have not yet been assigned a remittance ID.
  const unremittedRecords = allPaidRecords.filter(
    (record) => !record.remittance_id
  );

  const unremittedTotal = unremittedRecords.reduce(
    (total, record) => total + Number(record.amount || FEE),
    0
  );

  const exportPaidReport = () => {
    const doc = new jsPDF({ orientation: "landscape" });

    doc.setFontSize(15);
    doc.setFont("helvetica", "bold");
    doc.text("HOLY FAMILY ACADEMY", 14, 15);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text("LIBRARY CARD PAYMENT REPORT", 14, 22);
    doc.text(`Date Generated: ${fullDate(new Date())}`, 14, 28);

    autoTable(doc, {
      startY: 34,
      head: [[
        "Date Paid",
        "Full Name",
        "Grade",
        "Section",
        "Date Claimed",
        "Amount",
      ]],
      body: reportRecords.map((record) => [
        shortDate(record.paid_at),
        record.full_name || "",
        record.grade || "",
        record.section || "",
        shortDate(record.claimed_at),
        money(record.amount || FEE),
      ]),
      foot: [[
        "", "", "", "", "TOTAL",
        money(reportTotal),
      ]],
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 9,
        cellPadding: 3,
      },
      headStyles: {
        fillColor: [55, 55, 55],
        textColor: 255,
      },
      footStyles: {
        fillColor: [238, 238, 238],
        textColor: 20,
        fontStyle: "bold",
      },
    });

    doc.save("Library_Card_Paid_Report.pdf");
  };

  const exportReceiptPDF = async (remittance, records) => {
    const doc = new jsPDF();

    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("HOLY FAMILY ACADEMY", pageWidth / 2, 20, {
      align: "center",
    });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text("LIBRARY CARD COLLECTION", pageWidth / 2, 27, {
      align: "center",
    });

    doc.setFontSize(13);
    doc.text("REMITTANCE RECEIPT", pageWidth / 2, 36, {
      align: "center",
    });

    doc.setDrawColor(150);
    doc.line(15, 42, pageWidth - 15, 42);

    doc.setFontSize(10);
    doc.text(`Receipt No.: R-${remittance.id}`, 15, 52);
    doc.text(`Date Remitted: ${fullDate(remittance.remitted_at)}`, 15, 59);
    doc.text(`Total Number of Requests: ${remittance.record_count}`, 15, 66);

    autoTable(doc, {
      startY: 74,
      head: [["Full Name", "Grade", "Section", "Amount"]],
      body: records.map((record) => [
        record.full_name || "",
        record.grade || "",
        record.section || "",
        money(record.amount || FEE),
      ]),
      theme: "grid",
      styles: { fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [55, 55, 55] },
    });

    const finalY = (doc.lastAutoTable?.finalY || 85) + 14;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(
      `TOTAL REMITTED: ${money(remittance.total_amount)}`,
      pageWidth - 15,
      finalY,
      { align: "right" }
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text("Prepared by: __________________________", 15, finalY + 28);
    doc.text("Received by: __________________________", 15, finalY + 43);

    doc.save(`Remittance_Receipt_R-${remittance.id}.pdf`);
  };

  const exportRemittanceHistory = () => {
    const doc = new jsPDF({ orientation: "landscape" });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text("HOLY FAMILY ACADEMY", 14, 15);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text("LIBRARY CARD REMITTANCE HISTORY", 14, 22);
    doc.text(`Date Generated: ${fullDate(new Date())}`, 14, 28);

    autoTable(doc, {
      startY: 34,
      head: [[
        "Receipt No.",
        "Date Remitted",
        "Number of Requests",
        "Total Amount",
      ]],
      body: remittances.map((item) => [
        `R-${item.id}`,
        fullDate(item.remitted_at),
        String(item.record_count || 0),
        money(item.total_amount),
      ]),
      foot: [[
        "",
        "TOTAL REMITTANCES",
        String(remittances.reduce(
          (sum, item) => sum + Number(item.record_count || 0), 0
        )),
        money(remittances.reduce(
          (sum, item) => sum + Number(item.total_amount || 0), 0
        )),
      ]],
      theme: "grid",
      styles: { fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [55, 55, 55] },
      footStyles: {
        fillColor: [238, 238, 238],
        textColor: 20,
        fontStyle: "bold",
      },
    });

    doc.save("Library_Card_Remittance_History.pdf");
  };

  const createRemittance = async () => {
    if (!unremittedRecords.length) {
      fail("There are no paid requests waiting for remittance.");
      return;
    }

    const confirmed = window.confirm(
      `Create a remittance for ${unremittedRecords.length} paid request(s), totaling ${money(unremittedTotal)}?`
    );

    if (!confirmed) return;

    setSaving(true);
    setNotice("");
    setError("");

    // Create the receipt record first.
    const { data: receipt, error: receiptError } = await supabase
      .from(REMITTANCES)
      .insert({
        record_count: unremittedRecords.length,
        total_amount: unremittedTotal,
        notes: "Library card collection",
      })
      .select()
      .single();

    if (receiptError) {
      setSaving(false);
      fail(receiptError.message);
      return;
    }

    // Link the included paid requests to this receipt.
    const ids = unremittedRecords.map((record) => record.id);

    const { error: linkError } = await supabase
      .from(REQUESTS)
      .update({ remittance_id: receipt.id })
      .in("id", ids);

    setSaving(false);

    if (linkError) {
      fail(
        `Receipt R-${receipt.id} was created, but the requests could not be linked. Do not create another remittance until this is checked. ${linkError.message}`
      );
      await fetchData();
      return;
    }

    await fetchData();
    notify(`Remittance R-${receipt.id} successfully recorded.`);
    await viewReceipt(receipt);
  };

  const viewReceipt = async (receipt) => {
    setSelectedReceipt(receipt);
    setReceiptRecords([]);
    setReceiptLoading(true);

    const { data, error: detailError } = await supabase
      .from(REQUESTS)
      .select("*")
      .eq("remittance_id", receipt.id)
      .order("created_at", { ascending: true });

    if (detailError) {
      fail(detailError.message);
    } else {
      setReceiptRecords(data || []);
    }

    setReceiptLoading(false);
  };

  const totalRemitted = remittances.reduce(
    (sum, item) => sum + Number(item.total_amount || 0),
    0
  );

  const totalRemittedRequests = remittances.reduce(
    (sum, item) => sum + Number(item.record_count || 0),
    0
  );

  const RequestTable = ({ records, mode }) => (
    <div className="lcr-table-scroll">
      <table className="lcr-table">
        <thead>
          <tr>
            <th>Date Requested</th>
            <th>Full Name</th>
            <th>Grade</th>
            <th>Section</th>
            <th>Payment</th>
            {mode !== "pending" && <th>Claim</th>}
            {mode === "pending" && <th>Printing</th>}
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr key={record.id}>
              <td>{shortDate(record.created_at)}</td>
              <td className="lcr-person">{record.full_name}</td>
              <td>{record.grade}</td>
              <td>{record.section}</td>
              <td>
                {record.paid_at ? (
                  <span className="lcr-state lcr-state-paid">
                    Paid · {shortDate(record.paid_at)}
                  </span>
                ) : (
                  <button
                    className="lcr-action lcr-action-dark"
                    onClick={() => markPaid(record)}
                  >
                    Mark Paid
                  </button>
                )}
              </td>

              {mode !== "pending" && (
                <td>
                  {record.claimed_at ? (
                    <span className="lcr-state lcr-state-claimed">
                      Claimed · {shortDate(record.claimed_at)}
                    </span>
                  ) : (
                    <button
                      className="lcr-action lcr-action-light"
                      onClick={() => markClaimed(record)}
                    >
                      Mark Claimed
                    </button>
                  )}
                </td>
              )}

              {mode === "pending" && (
                <td>
                  <button
                    className="lcr-action lcr-action-light"
                    onClick={() => markPrinted(record)}
                  >
                    Mark Printed
                  </button>
                </td>
              )}

              <td>{money(record.amount || FEE)}</td>
            </tr>
          ))}

          {records.length === 0 && (
            <tr>
              <td colSpan={mode === "pending" ? 7 : 7} className="lcr-empty">
                No records in this table.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <main className="lcr-page">
      <header className="lcr-header">
        <div>
          <h2>Library Card Management</h2>
          <p>Student requests, printing, payment, claiming, and remittance.</p>
        </div>
        <button className="lcr-button lcr-button-light" onClick={fetchData}>
          Refresh
        </button>
      </header>

      {notice && <div className="lcr-alert lcr-alert-success">{notice}</div>}
      {error && <div className="lcr-alert lcr-alert-error">{error}</div>}

      <section className="lcr-overview">
        <div><span>Total Requests</span><strong>{requests.length}</strong></div>
        <div><span>Pending</span><strong>{requests.filter((r) => !isPrinted(r)).length}</strong></div>
        <div><span>Ready to Claim</span><strong>{requests.filter((r) => isPrinted(r) && !isComplete(r)).length}</strong></div>
        <div><span>Completed</span><strong>{requests.filter(isComplete).length}</strong></div>
        <div><span>Unremitted Collection</span><strong>{money(unremittedTotal)}</strong></div>
      </section>

      <section className="lcr-panel">
        <div className="lcr-section-heading">
          <div>
            <h3>New Request</h3>
            <p>Every new request starts in the Pending Requests table.</p>
          </div>
          <div className="lcr-fixed-fee">
            <span>Fixed Card Fee</span>
            <strong>{money(FEE)}</strong>
          </div>
        </div>

        <form className="lcr-form" onSubmit={addRequest}>
          <label>
            Full Name
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Enter full name"
            />
          </label>

          <label>
            Grade
            <select value={grade} onChange={(e) => setGrade(e.target.value)}>
              <option value="">Select grade</option>
              {GRADES.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>

          <label>
            Section
            <input
              value={section}
              onChange={(e) => setSection(e.target.value)}
              placeholder="Enter section"
            />
          </label>

          <label>
            Amount
            <input value={money(FEE)} readOnly />
          </label>

          <button className="lcr-button lcr-button-dark" disabled={saving}>
            {saving ? "Saving..." : "Add Request"}
          </button>
        </form>
      </section>

      <nav className="lcr-tabs">
        <button className={activeTab === "pending" ? "selected" : ""} onClick={() => setActiveTab("pending")}>
          1. Pending Requests <span>{requests.filter((r) => !isPrinted(r)).length}</span>
        </button>
        <button className={activeTab === "ready" ? "selected" : ""} onClick={() => setActiveTab("ready")}>
          2. Printed – Ready to Claim <span>{requests.filter((r) => isPrinted(r) && !isComplete(r)).length}</span>
        </button>
        <button className={activeTab === "completed" ? "selected" : ""} onClick={() => setActiveTab("completed")}>
          3. Claimed and Paid <span>{requests.filter(isComplete).length}</span>
        </button>
        <button className={activeTab === "report" ? "selected" : ""} onClick={() => setActiveTab("report")}>
          Paid Report
        </button>
        <button className={activeTab === "remittance" ? "selected" : ""} onClick={() => setActiveTab("remittance")}>
          Remittance
        </button>
      </nav>

      {loading ? (
        <section className="lcr-panel lcr-loading">Loading records...</section>
      ) : (
        <>
          {["pending", "ready", "completed"].includes(activeTab) && (
            <section className="lcr-panel">
              <div className="lcr-section-heading">
                <div>
                  <h3>
                    {activeTab === "pending" && "Pending Requests"}
                    {activeTab === "ready" && "Printed – Ready to Claim"}
                    {activeTab === "completed" && "Claimed and Paid"}
                  </h3>
                  <p>
                    {activeTab === "pending" && "Mark payment and printing independently."}
                    {activeTab === "ready" && "Mark payment and claiming independently."}
                    {activeTab === "completed" && "All requests in this table are printed, paid, and claimed."}
                  </p>
                </div>
                <span className="lcr-record-count">
                  {activeTab === "pending" && pendingRecords.length}
                  {activeTab === "ready" && readyRecords.length}
                  {activeTab === "completed" && completedRecords.length} record(s)
                </span>
              </div>

              <div className="lcr-toolbar">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, grade, or section..."
                />
              </div>

              {activeTab === "pending" && (
                <RequestTable records={pendingRecords} mode="pending" />
              )}
              {activeTab === "ready" && (
                <RequestTable records={readyRecords} mode="ready" />
              )}
              {activeTab === "completed" && (
                <RequestTable records={completedRecords} mode="completed" />
              )}
            </section>
          )}

          {activeTab === "report" && (
            <section className="lcr-panel">
              <div className="lcr-section-heading">
                <div>
                  <h3>All Paid Requests</h3>
                  <p>Includes paid requests whether already remitted or not.</p>
                </div>
                <button
                  className="lcr-button lcr-button-dark"
                  onClick={exportPaidReport}
                  disabled={!reportRecords.length}
                >
                  Export Paid Report PDF
                </button>
              </div>

              <div className="lcr-report-total">
                <div>
                  <span>Number of Paid Requests</span>
                  <strong>{reportRecords.length}</strong>
                </div>
                <div>
                  <span>Total Paid Amount</span>
                  <strong>{money(reportTotal)}</strong>
                </div>
              </div>

              <div className="lcr-toolbar lcr-report-toolbar">
                <input
                  value={reportSearch}
                  onChange={(e) => setReportSearch(e.target.value)}
                  placeholder="Search name, grade, or section..."
                />
                <label>
                  Paid From
                  <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                </label>
                <label>
                  Paid To
                  <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
                </label>
              </div>

              <div className="lcr-table-scroll">
                <table className="lcr-table">
                  <thead>
                    <tr>
                      <th>Date Paid</th>
                      <th>Full Name</th>
                      <th>Grade</th>
                      <th>Section</th>
                      <th>Date Claimed</th>
                      <th>Remittance</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportRecords.map((record) => (
                      <tr key={record.id}>
                        <td>{fullDate(record.paid_at)}</td>
                        <td className="lcr-person">{record.full_name}</td>
                        <td>{record.grade}</td>
                        <td>{record.section}</td>
                        <td>{shortDate(record.claimed_at)}</td>
                        <td>{record.remittance_id ? `R-${record.remittance_id}` : "Not remitted"}</td>
                        <td>{money(record.amount || FEE)}</td>
                      </tr>
                    ))}
                    {!reportRecords.length && (
                      <tr><td colSpan="7" className="lcr-empty">No paid records found.</td></tr>
                    )}
                  </tbody>
                  {reportRecords.length > 0 && (
                    <tfoot>
                      <tr>
                        <td colSpan="6">TOTAL</td>
                        <td>{money(reportTotal)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </section>
          )}

          {activeTab === "remittance" && (
            <>
              <section className="lcr-panel">
                <div className="lcr-section-heading">
                  <div>
                    <h3>Current Collection</h3>
                    <p>Only paid requests that have not yet been remitted are counted here.</p>
                  </div>
                </div>

                <div className="lcr-remittance-current">
                  <div>
                    <span>Paid Requests to Remit</span>
                    <strong>{unremittedRecords.length}</strong>
                  </div>
                  <div>
                    <span>Current Collection</span>
                    <strong>{money(unremittedTotal)}</strong>
                  </div>
                  <button
                    className="lcr-button lcr-button-dark"
                    onClick={createRemittance}
                    disabled={saving || !unremittedRecords.length}
                  >
                    {saving ? "Processing..." : "Remit Collection"}
                  </button>
                </div>
              </section>

              <section className="lcr-panel">
                <div className="lcr-section-heading">
                  <div>
                    <h3>Remittance History</h3>
                    <p>Each remittance is saved as a separate historical receipt.</p>
                  </div>
                  <button
                    className="lcr-button lcr-button-light"
                    onClick={exportRemittanceHistory}
                    disabled={!remittances.length}
                  >
                    Export History PDF
                  </button>
                </div>

                <div className="lcr-table-scroll">
                  <table className="lcr-table">
                    <thead>
                      <tr>
                        <th>Receipt No.</th>
                        <th>Date Remitted</th>
                        <th>Number of Requests</th>
                        <th>Total Amount</th>
                        <th>Receipt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {remittances.map((item) => (
                        <tr key={item.id}>
                          <td className="lcr-person">R-{item.id}</td>
                          <td>{fullDate(item.remitted_at)}</td>
                          <td>{item.record_count}</td>
                          <td>{money(item.total_amount)}</td>
                          <td>
                            <button
                              className="lcr-action lcr-action-light"
                              onClick={() => viewReceipt(item)}
                            >
                              View Receipt
                            </button>
                          </td>
                        </tr>
                      ))}
                      {!remittances.length && (
                        <tr><td colSpan="5" className="lcr-empty">No remittance history yet.</td></tr>
                      )}
                    </tbody>
                    {remittances.length > 0 && (
                      <tfoot>
                        <tr>
                          <td colSpan="2">TOTAL REMITTED</td>
                          <td>{totalRemittedRequests}</td>
                          <td>{money(totalRemitted)}</td>
                          <td></td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {selectedReceipt && (
        <div className="lcr-modal-backdrop" onClick={() => setSelectedReceipt(null)}>
          <div className="lcr-modal" onClick={(e) => e.stopPropagation()}>
            <div className="lcr-receipt">
              <div className="lcr-receipt-heading">
                <h2>HOLY FAMILY ACADEMY</h2>
                <p>LIBRARY CARD COLLECTION</p>
                <strong>REMITTANCE RECEIPT</strong>
              </div>

              <div className="lcr-receipt-info">
                <div><span>Receipt Number</span><strong>R-{selectedReceipt.id}</strong></div>
                <div><span>Date Remitted</span><strong>{fullDate(selectedReceipt.remitted_at)}</strong></div>
                <div><span>Number of Requests</span><strong>{selectedReceipt.record_count}</strong></div>
              </div>

              <h4>Collection Details</h4>

              {receiptLoading ? (
                <p className="lcr-empty">Loading receipt...</p>
              ) : (
                <div className="lcr-table-scroll">
                  <table className="lcr-table">
                    <thead>
                      <tr><th>Full Name</th><th>Grade / Section</th><th>Amount</th></tr>
                    </thead>
                    <tbody>
                      {receiptRecords.map((record) => (
                        <tr key={record.id}>
                          <td>{record.full_name}</td>
                          <td>{record.grade} / {record.section}</td>
                          <td>{money(record.amount || FEE)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="lcr-receipt-total">
                <span>TOTAL REMITTED</span>
                <strong>{money(selectedReceipt.total_amount)}</strong>
              </div>

              <div className="lcr-receipt-signatures">
                <span>Prepared by: ____________________</span>
                <span>Received by: ____________________</span>
              </div>
              <p className="lcr-receipt-thanks">Thank you.</p>
            </div>

            <div className="lcr-modal-actions">
              <button
                className="lcr-button lcr-button-dark"
                disabled={receiptLoading}
                onClick={() => exportReceiptPDF(selectedReceipt, receiptRecords)}
              >
                Export Receipt PDF
              </button>
              <button className="lcr-button lcr-button-light" onClick={() => setSelectedReceipt(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
