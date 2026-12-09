
import React, { useState } from "react";
import "./Registration.css";
import { supabase } from "../lib/supabase";

const purposesList = [
  "Aralinks",
  "Research",
  "Epic Reading",
  "Reading",
  "Trivia Search",
  "Print",
  "Investigatory Project",
];

const gradeOptions = [
  "Grade 1",
  "Grade 2",
  "Grade 3",
  "Grade 4",
  "Grade 5",
  "Grade 6",
  "Teacher",
  "Non-Teaching Personnel",
];

export default function Registration() {
  const [grade, setGrade] = useState("");
  const [purposes, setPurposes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [registrationCode, setRegistrationCode] = useState("");
  const [showReference, setShowReference] = useState(false);
  const [sessionExpiration, setSessionExpiration] = useState("");

  const closeReference = () => {
    setShowReference(false);
    setRegistrationCode("");
    setSessionExpiration("");
  };

  const togglePurpose = (purpose) => {
    setPurposes((current) =>
      current.includes(purpose)
        ? current.filter((item) => item !== purpose)
        : [...current, purpose]
    );

    setErrorMessage("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage("");

    if (!grade) {
      setErrorMessage("Please select your grade or role.");
      return;
    }

    if (purposes.length === 0) {
      setErrorMessage("Please select at least one purpose.");
      return;
    }

    setLoading(true);

    try {
      const sessionIn = new Date();

      const sessionOut = new Date(
        sessionIn.getTime() + 15 * 60 * 1000
      );

      const { data, error } = await supabase
        .from("logs")
        .insert([
          {
            grade,
            purposes,
            session_in: sessionIn.toISOString(),
            session_out: sessionOut.toISOString(),
          },
        ])
        .select("fullname")
        .single();

      if (error) throw error;

      // Reset registration form
      setGrade("");
      setPurposes([]);

      // Set registration reference
      setRegistrationCode(data.fullname || "");

      // Set formatted session expiration time
      setSessionExpiration(
        sessionOut.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        })
      );

      // Display registration popup
      setShowReference(true);

      // Automatically close popup after 3 seconds
      window.setTimeout(() => {
        closeReference();
      }, 5000);

    } catch (error) {
      console.error("Registration error:", error);

      setErrorMessage(
        error.message || "Registration failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="registration-page">

      {/* LEFT PANEL - REMINDERS */}
      <section className="reminders-panel">

        <div className="school-brand">
          <img
            src="/logo.jpg"
            alt="Holy Family Academy Logo"
            className="hfa-logo"
          />

          <div>
            <h1>Holy Family Academy</h1>
            <p>Grade School</p>
          </div>
        </div>

        <div className="reminders-content">

          <p className="section-label">
            INTERNET & RESEARCH SECTION
          </p>

          <h2>Computer Use Reminders</h2>

          <p className="reminders-intro">
            Please observe the following guidelines while using the computers.
          </p>

          <div className="reminder-list">

            <div className="reminder-item">
              <span>01</span>
              <p>
                Use the computers for educational activities and research only.
              </p>
            </div>

            <div className="reminder-item">
              <span>02</span>
              <p>
                Observe the 15-minute computer session limit.
              </p>
            </div>

            <div className="reminder-item">
              <span>03</span>
              <p>
                Do not access games, social media, or unrelated websites.
              </p>
            </div>

            <div className="reminder-item">
              <span>04</span>
              <p>
                Handle all computer equipment and accessories properly.
              </p>
            </div>

            <div className="reminder-item">
              <span>05</span>
              <p>
                Close your tabs and log out of your accounts after use.
              </p>
            </div>

          </div>
        </div>

        <div className="reminders-footer">
          <p>Use technology responsibly.</p>
        </div>

      </section>

      {/* RIGHT PANEL - REGISTRATION */}
      <section className="registration-panel">

        <div className="registration-container">

          <div className="registration-heading">

            <p className="form-label">
              STUDENT COMPUTER ACCESS
            </p>

            <h2>Workstation Registration</h2>

            <p>
              Select your grade or role and indicate your purpose.
            </p>

          </div>

          <form onSubmit={handleSubmit}>

            {/* GRADE / ROLE */}
            <div className="form-group">

              <label htmlFor="grade">
                Grade / Role
              </label>

              <select
                id="grade"
                value={grade}
                onChange={(e) => {
                  setGrade(e.target.value);
                  setErrorMessage("");
                }}
                disabled={loading}
              >
                <option value="">
                  Select your grade or role
                </option>

                {gradeOptions.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}

              </select>

            </div>

            {/* PURPOSE */}
            <div className="form-group purpose-group">

              <label>
                Purpose of Computer Use
              </label>

              <p className="field-description">
                Select all that apply.
              </p>

              <div className="purpose-grid">

                {purposesList.map((purpose) => (

                  <label
                    key={purpose}
                    className={`purpose-option ${
                      purposes.includes(purpose) ? "selected" : ""
                    }`}
                  >

                    <input
                      type="checkbox"
                      checked={purposes.includes(purpose)}
                      onChange={() => togglePurpose(purpose)}
                      disabled={loading}
                    />

                    <span>{purpose}</span>

                  </label>

                ))}

              </div>

            </div>

            {/* ERROR MESSAGE */}
            {errorMessage && (
              <div className="registration-error">
                {errorMessage}
              </div>
            )}

            {/* REGISTER BUTTON */}
            <button
              type="submit"
              className="register-button"
              disabled={loading}
            >
              {loading ? "Registering..." : "Register"}
            </button>

            <p className="session-note">
              Each registration is valid for 15 minutes.
            </p>

          </form>

        </div>

      </section>

      {/* REGISTRATION REFERENCE POPUP */}
      {showReference && (
        <div className="reference-overlay">

          <div className="reference-popup">

            <span>REGISTRATION REFERENCE</span>

            <strong>{registrationCode}</strong>

            <p
              style={{
                margin: "5px 0 0",
                color: "#333333",
                fontSize: "14px",
                lineHeight: 1.6,
                textAlign: "center",
              }}
            >
              You may now use the computer until your session expires.
            </p>

            <div
              style={{
                marginTop: "5px",
                padding: "12px 18px",
                width: "100%",
                background: "#f0f4fa",
                color: "#173f7a",
                textAlign: "center",
              }}
            >
              <span
                style={{
                  display: "block",
                  marginBottom: "5px",
                  fontSize: "11px",
                  letterSpacing: "0.5px",
                }}
              >
                SESSION EXPIRES AT
              </span>

              <strong
                style={{
                  fontSize: "22px",
                  letterSpacing: "0",
                }}
              >
                {sessionExpiration}
              </strong>
            </div>

            <button
              type="button"
              onClick={closeReference}
              style={{
                width: "100%",
                minHeight: "44px",
                marginTop: "8px",
                border: "none",
                borderRadius: "0",
                background: "#173f7a",
                color: "#ffffff",
                fontSize: "14px",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              CLOSE
            </button>

          </div>

        </div>
      )}

    </main>
  );
}
