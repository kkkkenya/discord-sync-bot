# Figure coverage by unit

Made by `node tools/unit-coverage.js` from the hub's 200 units. The needs come from each unit's title, so treat a row as a lead, not a verdict.

## By department

| Dept | Units | Matched | Unmatched | Top missing needs |
|---|---|---|---|---|
| EAR | 38 | 33 | EAR 201, EAR 411, EAR 502, EAR 510, EAR 514 | Mohr's circle and stress transformation (6); aerofoil and flight diagrams (lift, drag, V-n) (5); root locus, Nyquist, pole-zero and step-response plots (5); thin-walled sections and shear flow (4) |
| EBE | 26 | 21 | EBE 201, EBE 205, EBE 301, EBE 502, EBE 505 | open channels and specific energy (4); P-v and T-s cycle diagrams (3); gear trains and cam profiles (2); Mohr's circle and stress transformation (2) |
| EBM | 11 | 5 | EBM 300, EBM 302, EBM 402, EBM 502, EBM 503, EBM 505 | — |
| ECU | 19 | 14 | ECU 100, ECU 102, ECU 302, ECU 400, ECU 500 | vectors and force resolution (1) |
| ECV | 27 | 24 | ECV 200, ECV 300, ECV 306 | open channels and specific energy (4); indeterminate beams, frames and trusses (3); influence lines and moving loads (3); soil tests, earth pressure and bearing capacity (3) |
| EEE | 30 | 29 | EEE 100 | mesh/nodal circuits, Thevenin, transients and op-amps (7); three-phase systems (5); logic gates, K-maps, flip-flops and timing (3); one-line diagrams and faults (3) |
| EMM | 45 | 34 | EMM 100 / EAR 100 / EBE 100, EMM 101 / EAR 104 / EBE 102, EMM 108 / EAR 102, EMM 201, EMM 212 / EAR 205, EMM 216 / EAR 208, EMM 217 / EAR 207, EMM 318 / EAR 306, EMM 414, EMM 504, EMM 507 | open channels and specific energy (4); P-v and T-s cycle diagrams (4); velocity triangles for turbomachines (4); vibration and modes (3) |
| SMA | 1 | 1 | — | — |
| UCU | 3 | 0 | UCU 100 / UCU 110, UCU 111, UCU 112 | — |

## Missing drawers, by how many units need them

| Diagram | Units | Some of them |
|---|---|---|
| open channels and specific energy | 13 | EAR 202, EBE 202, EBE 302, EBE 401, EBE 405, ECV 202, … |
| Mohr's circle and stress transformation | 12 | EAR 206, EAR 300, EAR 312, EAR 404, EAR 409, EAR 506, … |
| P-v and T-s cycle diagrams | 10 | EAR 400, EAR 407, EBE 203, EBE 305, EBE 403, EEE 201, … |
| root locus, Nyquist, pole-zero and step-response plots | 10 | EAR 402, EAR 410, EAR 412, EAR 501, EAR 506, EBE 504, … |
| velocity triangles for turbomachines | 9 | EAR 202, EAR 400, EAR 407, EBE 202, ECV 202, EMM 204, … |
| vibration and modes | 9 | EAR 307, EAR 410, EAR 501, EAR 506, EBE 304, EEE 212, … |
| mesh/nodal circuits, Thevenin, transients and op-amps | 9 | EAR 313, EEE 203, EEE 205, EEE 300, EEE 305, EEE 308, … |
| gear trains and cam profiles | 6 | EAR 307, EBE 304, EBE 404, EEE 212, EMM 301, EMM 402 |
| aerofoil and flight diagrams (lift, drag, V-n) | 5 | EAR 305, EAR 309, EAR 310, EAR 501, EAR 505 |
| rotating and reciprocating balancing | 5 | EAR 307, EBE 304, EEE 212, EMM 301, EMM 402 |
| three-phase systems | 5 | EEE 300, EEE 404, EEE 502, EEE 504, EEE 541 |
| thin-walled sections and shear flow | 4 | EAR 300, EAR 312, EAR 404, EAR 409 |
| logic gates, K-maps, flip-flops and timing | 4 | EAR 313, EEE 305, EEE 406, EEE 556 |
| soil tests, earth pressure and bearing capacity | 4 | EBE 300, ECV 301, ECV 403, ECV 503 |
| surveying traverses, levelling and curves | 4 | EBE 500, ECV 201, ECV 304, ECV 401 |
| orbits and trajectories | 3 | EAR 401, EAR 501, EAR 507 |
| psychrometric charts and air conditioning | 3 | EBE 402, EBE 403, EMM 408 / EAR 503 |
| indeterminate beams, frames and trusses | 3 | ECV 204, ECV 305, ECV 405 |
| influence lines and moving loads | 3 | ECV 204, ECV 305, ECV 405 |
| one-line diagrams and faults | 3 | EEE 404, EEE 502, EEE 504 |
| reinforced concrete and section design | 2 | ECV 404, ECV 501 |
| vectors and force resolution | 1 | ECU 106 |
| field lines and potentials | 1 | EEE 302 |
| ladder logic | 1 | EEE 556 |

## Each unit

| Unit | Title | Drawn now | Not drawn yet |
|---|---|---|---|
| EAR 200 | Engineering Mechanics I | joint, incline, pulley | — |
| EAR 202 | Fluid Mechanics I | graph | velocity triangles for turbomachines; open channels and specific energy |
| EAR 206 | Solid And Structural Mechanics | beam, shaft, joint | Mohr's circle and stress transformation |
| EAR 300 | Aircraft Structures I | beam, joint | Mohr's circle and stress transformation; thin-walled sections and shear flow |
| EAR 303 | Measurement And Instrumentation Systems | bode, graph | — |
| EAR 305 | Aerodynamics I | graph | aerofoil and flight diagrams (lift, drag, V-n) |
| EAR 307 | Mechanics of Machines | mechanism, graph | gear trains and cam profiles; vibration and modes; rotating and reciprocating balancing |
| EAR 309 | Aerodynamics II | graph | aerofoil and flight diagrams (lift, drag, V-n) |
| EAR 310 | Flight Mechanics | graph | aerofoil and flight diagrams (lift, drag, V-n) |
| EAR 312 | Aerospace Structures II | beam, joint | Mohr's circle and stress transformation; thin-walled sections and shear flow |
| EAR 313 | Digital Electronics | circuit, waveform | mesh/nodal circuits, Thevenin, transients and op-amps; logic gates, K-maps, flip-flops and timing |
| EAR 400 | Propulsion | graph | P-v and T-s cycle diagrams; velocity triangles for turbomachines |
| EAR 401 | Orbit and Space Mechanics | graph | orbits and trajectories |
| EAR 402 | Control Systems II | bode, mermaid, graph | root locus, Nyquist, pole-zero and step-response plots |
| EAR 403 | Avionics | circuit | — |
| EAR 404 | Aircraft Structure and Design I | beam, joint | Mohr's circle and stress transformation; thin-walled sections and shear flow |
| EAR 405 | Telecommunications | waveform | — |
| EAR 406 | Modeling and Simulation | graph | — |
| EAR 407 | Gas Dynamics and Propulsion | graph | P-v and T-s cycle diagrams; velocity triangles for turbomachines |
| EAR 408 | Computational Fluid Dynamics | graph | — |
| EAR 409 | Aircraft Structure and Design II | beam, joint | Mohr's circle and stress transformation; thin-walled sections and shear flow |
| EAR 410 | Aerospace Vibration and Control | bode, mermaid, graph | root locus, Nyquist, pole-zero and step-response plots; vibration and modes |
| EAR 412 | Guidance and Navigation Systems | — | root locus, Nyquist, pole-zero and step-response plots |
| EAR 413 | Aerospace Engineering Project I | mermaid | — |
| EAR 501 | Aircraft And Spacecraft Flight Dynamics | graph | root locus, Nyquist, pole-zero and step-response plots; aerofoil and flight diagrams (lift, drag, V-n); vibration and modes; orbits and trajectories |
| EAR 504 | Radar And Satellite Systems | waveform | — |
| EAR 505 | Rotary Wing Aircraft Aeromechanics | graph | aerofoil and flight diagrams (lift, drag, V-n) |
| EAR 506 | Aircraft Vibration And Aero Elasticity | bode, graph | root locus, Nyquist, pole-zero and step-response plots; Mohr's circle and stress transformation; vibration and modes |
| EAR 507 | Spacecraft Design | — | orbits and trajectories |
| EAR 508 | Aerospace Engineering Project II | mermaid | — |
| EAR 509 | Aerospace Materials And Manufacturing | mermaid, graph | — |
| EAR 512 | Aircraft Manufacturing Technology | mermaid | — |
| EAR 513 | Aerospace Law Safety And Management | mermaid | — |
| EBE 200 | Computer Programming I | mermaid | — |
| EBE 202 | Fluid Mechanics I | graph | velocity triangles for turbomachines; open channels and specific energy |
| EBE 203 | Engineering Thermodynamics I | graph | P-v and T-s cycle diagrams |
| EBE 204 | Electrical Engineering I | circuit, phasor, power | — |
| EBE 300 | Soil Mechanics | graph | Mohr's circle and stress transformation; soil tests, earth pressure and bearing capacity |
| EBE 302 | Engineering Hydrology | graph | open channels and specific energy |
| EBE 303 | Principles of Crop Production | mermaid | — |
| EBE 304 | Mechanics of Machines II | mechanism, graph | gear trains and cam profiles; vibration and modes; rotating and reciprocating balancing |
| EBE 305 | Engineering Thermodynamics III | graph | P-v and T-s cycle diagrams |
| EBE 306 | Solid and Structural Mechanics I | beam, shaft, joint | Mohr's circle and stress transformation |
| EBE 401 | Irrigation and Drainage | graph | open channels and specific energy |
| EBE 402 | Agricultural Process Engineering I | — | psychrometric charts and air conditioning |
| EBE 403 | Refrigeration and Air Conditioning | — | P-v and T-s cycle diagrams; psychrometric charts and air conditioning |
| EBE 404 | Farm Power and Machinery I | mechanism, graph | gear trains and cam profiles |
| EBE 405 | Water Resources Engineering | graph | open channels and specific energy |
| EBE 406 | Agricultural Animal Production and Husbandry | mermaid | — |
| EBE 500 | Land Use Planning and Photogrammetry | — | surveying traverses, levelling and curves |
| EBE 501 | Engineering Design Project I | mermaid | — |
| EBE 503 | Quality Control Methods | graph | — |
| EBE 504 | Instrumentation and Control | bode, mermaid, graph | root locus, Nyquist, pole-zero and step-response plots |
| EBE 506 | Renewable Energy | graph | — |
| EBM 200 | Biomaterials | graph | — |
| EBM 301 | Properties of Biomaterials | graph | — |
| EBM 501 | Biomedical Instrumentation II | bode | — |
| EBM 504 | Biosensors | circuit | — |
| EBM 506 | Biomechanics II | incline, graph | — |
| ECU 101 | Physics for Engineers I | graph | — |
| ECU 103 | Physics II | graph | — |
| ECU 104 | Engineering Mathematics I | graph | — |
| ECU 105 | Engineering Mathematics II | graph | — |
| ECU 106 | Vectors | — | vectors and force resolution |
| ECU 107 | Calculus I | graph | — |
| ECU 109 | Fundamentals of Computing | mermaid | — |
| ECU 200 | Engineering Mathematics V | graph | — |
| ECU 201 | Engineering Mathematics VI | graph | — |
| ECU 202 | Engineering Maths VII (ODE) | graph | — |
| ECU 203 | Engineering Maths VIII (Transforms) | graph | — |
| ECU 300 | Engineering Mathematics IX | graph | — |
| ECU 301 | Mathematics X | graph | — |
| ECU 401 | Project Management | mermaid | — |
| ECV 101 | Material Science | graph | — |
| ECV 201 | Surveying I | — | surveying traverses, levelling and curves |
| ECV 202 | Fluid Mechanics I | graph | velocity triangles for turbomachines; open channels and specific energy |
| ECV 203 | Strength of Materials I | beam, shaft, graph | Mohr's circle and stress transformation |
| ECV 204 | Theory of Structures I | beam, joint | indeterminate beams, frames and trusses; influence lines and moving loads |
| ECV 205 | Civil Engineering Materials I | graph | — |
| ECV 301 | Soil Mechanics I | graph | Mohr's circle and stress transformation; soil tests, earth pressure and bearing capacity |
| ECV 302 | Hydraulics I | graph | open channels and specific energy |
| ECV 303 | Public Health Engineering I | mermaid | — |
| ECV 304 | Surveying III | — | surveying traverses, levelling and curves |
| ECV 305 | Theory of Structures III | beam, joint | indeterminate beams, frames and trusses; influence lines and moving loads |
| ECV 400 | Traffic Engineering I | graph | — |
| ECV 401 | Highway Engineering I | — | surveying traverses, levelling and curves |
| ECV 402 | Irrigation Engineering I | graph | open channels and specific energy |
| ECV 403 | Foundation Engineering I | — | soil tests, earth pressure and bearing capacity |
| ECV 404 | Structural Design I (Studio) | beam, joint | reinforced concrete and section design |
| ECV 405 | Theory of Structures V | beam, joint | indeterminate beams, frames and trusses; influence lines and moving loads |
| ECV 500 | Civil Engineering Project I | mermaid | — |
| ECV 501 | Structural Design III (Studio) | beam, joint | reinforced concrete and section design |
| ECV 502 | Water Resources Engineering I | graph | open channels and specific energy |
| ECV 503 | Highway Materials | graph | soil tests, earth pressure and bearing capacity |
| ECV 504 | Construction Management | mermaid | — |
| ECV 505 | Environmental Engineering | mermaid | — |
| ECV 506 | Public Health Engineering III | mermaid | — |
| EEE 200 | Introduction to Material Science | graph | — |
| EEE 201 | Thermodynamics | graph | P-v and T-s cycle diagrams |
| EEE 202 | Computer Programming II | mermaid | — |
| EEE 203 | Circuit Theory I | circuit, graph | mesh/nodal circuits, Thevenin, transients and op-amps |
| EEE 205 | Physical Electronics | circuit, waveform, graph | mesh/nodal circuits, Thevenin, transients and op-amps |
| EEE 212 | Mechanics of Machines | mechanism, graph | gear trains and cam profiles; vibration and modes; rotating and reciprocating balancing |
| EEE 300 | Electrical Machines II | circuit, phasor, power, graph | mesh/nodal circuits, Thevenin, transients and op-amps; three-phase systems |
| EEE 302 | Electromagnetic Fields | phasor, power | field lines and potentials |
| EEE 304 | Electrical Engineering Materials | circuit, phasor, power, graph | — |
| EEE 305 | Digital Electronics I | circuit, waveform | mesh/nodal circuits, Thevenin, transients and op-amps; logic gates, K-maps, flip-flops and timing |
| EEE 308 | Analogue Electronics I | circuit, waveform, graph | mesh/nodal circuits, Thevenin, transients and op-amps |
| EEE 310 | Control Systems I | bode, mermaid, graph | root locus, Nyquist, pole-zero and step-response plots |
| EEE 400 | Communication Systems I | waveform | — |
| EEE 402 | Complex Analysis for Engineers | graph | — |
| EEE 403 | Analogue Electronics III | circuit, waveform, graph | mesh/nodal circuits, Thevenin, transients and op-amps |
| EEE 404 | Power Systems II | phasor, power | three-phase systems; one-line diagrams and faults |
| EEE 405 | Power Electronics | circuit, waveform, graph | mesh/nodal circuits, Thevenin, transients and op-amps |
| EEE 406 | Microprocessor Systems and Applications | circuit | logic gates, K-maps, flip-flops and timing |
| EEE 410 | Signals and Systems | waveform, bode, graph | root locus, Nyquist, pole-zero and step-response plots |
| EEE 501 | Renewable Energy Technology | graph | — |
| EEE 502 | Power Systems Analysis | phasor, power | three-phase systems; one-line diagrams and faults |
| EEE 504 | Power Transmission and Distribution | circuit, phasor, power | three-phase systems; one-line diagrams and faults |
| EEE 507 | Energy Management and Environmental Protection | mermaid, graph | — |
| EEE 509 | Mobile and Wireless Communication | waveform | — |
| EEE 541 | Utilization of Electrical Energy | circuit, graph | three-phase systems |
| EEE 544 | Teletraffic Engineering | waveform, graph | — |
| EEE 545 | Satellite Communication | waveform | — |
| EEE 553 | Radio Communication Engineering | waveform | — |
| EEE 556 | Programmable Logic Controllers | — | logic gates, K-maps, flip-flops and timing; ladder logic |
| EMM 102 / EAR 101 | Intro to Material Science | graph | — |
| EMM 107 / EAR 103 | Engineering Materials | graph | — |
| EMM 109 / EAR 105 | Computer Programming I | mermaid | — |
| EMM 203 / EAR 203 | Engineering Thermodynamics I | graph | P-v and T-s cycle diagrams |
| EMM 204 | Fluid Mechanics I | graph | velocity triangles for turbomachines; open channels and specific energy |
| EMM 205 / EAR 301 | Fluid Mechanics II | graph | velocity triangles for turbomachines; open channels and specific energy |
| EMM 209 / EAR 204 | Electrical Engineering I | circuit, phasor, power | — |
| EMM 210 | Engineering Mechanics I | joint, incline, pulley | — |
| EMM 211 / EAR 210 | Mechanics II (Kinetics) | incline, pulley, graph | — |
| EMM 214 / EAR 211 / EBE 209 | Electrical Engineering II | circuit, phasor, power | — |
| EMM 218 | Engineering Materials | graph | — |
| EMM 219 / EAR 209 | Thermodynamics II | graph | P-v and T-s cycle diagrams |
| EMM 300 | Engineering Electronics | circuit, waveform | mesh/nodal circuits, Thevenin, transients and op-amps |
| EMM 301 | Mechanics of Machines I | mechanism, graph | gear trains and cam profiles; vibration and modes; rotating and reciprocating balancing |
| EMM 302 | Solid and Structural Mechanics I | beam, shaft, joint | Mohr's circle and stress transformation |
| EMM 305 | Metrology | graph | — |
| EMM 308 / EAR 302 | Computer Programming II | mermaid | — |
| EMM 312 | Fluid Mechanics III | graph | velocity triangles for turbomachines; open channels and specific energy |
| EMM 313 / EAR 303 | Measurement And Instrumentation | bode, graph | — |
| EMM 314 | Manufacturing Work Study | mermaid | — |
| EMM 400 / EAR 311 | Fluid Mechanics IV | graph | velocity triangles for turbomachines; open channels and specific energy |
| EMM 402 | Mechanics of Machines III | mechanism, graph | gear trains and cam profiles; vibration and modes; rotating and reciprocating balancing |
| EMM 403 | Solid And Structural Mechanics III | beam, shaft, joint | Mohr's circle and stress transformation |
| EMM 404 | Engineering Thermodynamics III | graph | P-v and T-s cycle diagrams |
| EMM 407 | Heat Transfer | graph | — |
| EMM 408 / EAR 503 | Refrigeration And Air Conditioning | — | P-v and T-s cycle diagrams; psychrometric charts and air conditioning |
| EMM 409 / EAR 511 | Manufacturing Processes I | mermaid | — |
| EMM 410 | Manufacturing Processes II | mermaid | — |
| EMM 413 | Operations Research | graph | — |
| EMM 416 / EAR 308 | Control Engineering I | bode, mermaid, graph | root locus, Nyquist, pole-zero and step-response plots |
| EMM 419 | Mechanical Vibrations | bode, graph | root locus, Nyquist, pole-zero and step-response plots; vibration and modes |
| EMM 500 | Systems And Reliability Engineering | graph | — |
| EMM 502 | Quality Management | mermaid | — |
| EMM 506 | Manufacturing Management | mermaid | — |
| SMA 330 | Numerical Analysis I | graph | — |

## No diagram need found (39)

EAR 201, EAR 411, EAR 502, EAR 510, EAR 514, EBE 201, EBE 205, EBE 301, EBE 502, EBE 505, EBM 300, EBM 302, EBM 402, EBM 502, EBM 503, EBM 505, ECU 100, ECU 102, ECU 302, ECU 400, ECU 500, ECV 200, ECV 300, ECV 306, EEE 100, EMM 100 / EAR 100 / EBE 100, EMM 101 / EAR 104 / EBE 102, EMM 108 / EAR 102, EMM 201, EMM 212 / EAR 205, EMM 216 / EAR 208, EMM 217 / EAR 207, EMM 318 / EAR 306, EMM 414, EMM 504, EMM 507, UCU 100 / UCU 110, UCU 111, UCU 112
