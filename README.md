
# ROAD VISION AI
### AI-Powered Road Damage Detection, Severity Assessment & Complaint Management System

ROAD VISION AI is an intelligent road damage detection and reporting platform that combines Deep Learning, Computer Vision, and GPS-based complaint management.

The system is designed around **DACT-Net**, a hybrid Convolutional Neural Network (CNN) and Vision Transformer architecture for road damage classification.

Citizens can submit road damage complaints using uploaded images or live camera captures, while authorized department staff can perform AI-based damage detection, assess severity, and monitor road repair progress.

---

## Project Overview

Maintaining road infrastructure is essential for transportation safety. Traditional road inspections can require significant manual effort and may delay the identification of damaged road surfaces.

ROAD VISION AI aims to address these challenges through an AI-assisted road monitoring and public complaint management system.

The platform supports:

- Automated road damage classification
- Image upload and live camera capture
- GPS-based location reporting
- Rule-based road damage severity assessment
- Citizen registration and authentication
- Public complaint submission and tracking
- Road Safety Department dashboards
- Administrator account management
- Repair status monitoring
- Public comments and official department replies

---

## Research Background

**Base Research Paper:**

*Hybrid Vision Transformer and Convolutional Network for Automated Road Damage Detection*

**Journal:** IET Image Processing (2026)

**DOI:** https://doi.org/10.1049/ipr2.70330

The base research explores the combination of Convolutional Neural Networks and Vision Transformers for road surface damage classification.

Building on this research direction, ROAD VISION AI investigates the use of selective token processing and CNN–Transformer feature learning through the proposed DACT-Net architecture.

The application extends road damage classification into a structured reporting and maintenance management workflow.

---

## Proposed AI Architecture — DACT-Net

DACT-Net is designed to combine local visual features with contextual information for road damage classification.

### Architecture Components

**1. ResNet50 CNN Backbone**
- Extracts local road surface features.
- Learns patterns such as cracks, pothole edges, and surface textures.

**2. Feature Embedding**
- Converts extracted visual features into Transformer-compatible representations.

**3. Selective Token Processing**
- Selects informative visual tokens.
- Investigates reducing redundant computation.

**4. Sparse Vision Transformer**
- Learns relationships between selected visual features.
- Captures contextual information across road regions.

**5. Hybrid Feature Fusion**
- Combines CNN and Transformer representations.

**6. Classification Head**
- Predicts the road damage category.

**7. Consistency Learning**
- Investigates Jensen–Shannon divergence-based regularization during model training.

### AI Workflow

    Road Image
         |
         v
    Image Preprocessing
         |
         v
    ResNet50 CNN Backbone
         |
         v
    Feature Embedding
         |
         v
    Selective Token Processing
         |
         v
    Sparse Vision Transformer
         |
         v
    Hybrid Feature Fusion
         |
         v
    Classification Head
         |
         v
    Road Damage Prediction

### Supported Damage Categories

The model classifies road images into three categories:

1. **Crack** — Fractures or cracks appearing on road surfaces.
2. **Pothole** — Depressions or holes caused by road deterioration.
3. **Asphalt Deformation** — Uneven, distorted, or deformed asphalt surfaces.

The model performs image-level classification. It does not automatically measure real-world pothole depth or generate damage bounding boxes.

---

## Main Features

### 1. Citizen Registration and Login

Citizens can:

- Create an account.
- Sign in securely.
- Upload road damage photographs.
- Capture road images using a live camera.
- Share GPS coordinates with permission.
- Submit road damage complaints.
- Receive a unique report tracking ID.
- Track repair progress.
- View public complaints.
- Submit comments for administrator approval.

**Security:** Citizens cannot access AI damage detection, model confidence scores, or department administration functions.

### 2. Road Safety Department

Authorized department staff can:

- Log in using department credentials.
- View submitted road damage reports.
- Access uploaded road images.
- View GPS coordinates when shared with consent.
- Run DACT-Net AI detection.
- View predicted damage classes and confidence scores.
- Assess and verify road damage severity.
- Prioritize reports requiring attention.
- Update repair statuses.
- Publish official replies.
- View report notifications.

### 3. Administrator Dashboard

Administrators have all department-level permissions and can additionally:

- Create department staff accounts.
- Create administrator accounts.
- Enable or disable staff accounts.
- Review pending public comments.
- Approve or reject comments.
- Manage overall system access.

### 4. Road Damage Severity Assessment

ROAD VISION AI includes a rule-based severity assessment feature.

Department staff assess four factors:

- Damage extent
- Depth or surface deformation
- Traffic impact
- Safety exposure

Each factor receives a score from 1 to 3.

**Severity classification:**

| Total Score | Severity |
|------------|----------|
| 4–5 | Low |
| 6–8 | Medium |
| 9–12 | High |

Verified immediate safety hazards can override the calculated score and receive high priority.

Severity assessments are provisional until verified by authorized department staff.

**Note:** These are project-defined prioritization rules, not validated civil engineering safety standards.

### 5. Complaint Tracking

Every submitted complaint receives a unique tracking ID.

The repair workflow follows these stages:

    Submitted
        |
        v
    Under Review
        |
        v
    Assigned
        |
        v
    In Progress
        |
        v
    Resolved

Reports can also be rejected with a recorded reason.

Citizens can track their reports through the public tracking interface.

### 6. Public Complaints and Comments

The public complaints section allows users to:

- Browse submitted road complaints.
- View general road locations.
- Check repair statuses.
- View verified severity levels.
- Read approved comments.
- Read official department replies.

Authenticated citizens can submit comments, which require administrator approval before publication.

Private GPS coordinates and restricted AI prediction information are not exposed through public reporting endpoints.

---

## Technologies Used

### Artificial Intelligence and Deep Learning

- Python
- PyTorch
- Torchvision
- ResNet50
- Vision Transformers
- NumPy
- Pandas
- Scikit-learn
- OpenCV
- Pillow

### Backend

- FastAPI
- Python
- SQLite
- Uvicorn
- REST APIs
- Token-based authentication
- Role-based access control

### Frontend

- React.js
- JavaScript
- Vite
- Tailwind CSS
- Lucide React
- HTML5
- CSS3
- Browser Camera API
- Browser Geolocation API

### Research and Development

- Google Colab
- Jupyter Notebook
- CUDA GPU
- Matplotlib
- Git
- GitHub
- Visual Studio Code

---

## Project Structure

```text
ROAD-VISION-AI/
|
|-- backend/
|   |-- main.py
|   |-- app/
|   |   |-- __init__.py
|   |   |-- auth.py
|   |   |-- admin.py
|   |   |-- comments.py
|   |   |-- reporting.py
|   |   |-- inference.py
|   |
|   |-- checkpoints/
|   |   |-- dactnet_best_25epochs.pth
|   |
|   |-- data/
|       |-- images/
|       |-- road_reports.db
|
|-- frontend/
|   |-- index.html
|   |-- package.json
|   |-- vite.config.js
|   |
|   |-- src/
|       |-- App.jsx
|       |-- AdminDashboard.jsx
|       |-- DepartmentDashboard.jsx
|       |-- PublicComplaints.jsx
|       |-- ReportTracking.jsx
|       |-- ReportComments.jsx
|       |-- main.jsx
|       |-- index.css
|
|-- README.md
```

The structure above represents the main application files. Additional research notebooks, dependency files, and configuration files may be included in the repository.

---

## Installation and Setup

### Prerequisites

Install:

- Python 3.10 or later, compatible with the project's dependencies
- Node.js and npm
- Git
- Visual Studio Code or another code editor

A CUDA-compatible GPU is recommended for model training.

### Step 1: Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/ROAD-VISION-AI.git
cd ROAD-VISION-AI
```

Replace `YOUR_USERNAME` with your GitHub username.

### Step 2: Set Up the Backend

Open a terminal:

```bash
cd backend
```

Create a virtual environment:

```bash
python -m venv .venv
```

Activate it on Windows PowerShell:

```powershell
.\.venv\Scripts\Activate.ps1
```

Install backend dependencies:

```bash
pip install -r requirements.txt
```

Make sure `requirements.txt` contains the dependencies required by your actual backend and inference implementation.

### Step 3: Set Up the Trained Model

Place the compatible trained DACT-Net checkpoint at:

```text
backend/checkpoints/dactnet_best_25epochs.pth
```

The model checkpoint must match the architecture defined in the inference code.

For GitHub repositories that do not include large model checkpoints, obtain the trained checkpoint separately before running inference.

### Step 4: Create Administrator Credentials

From the `backend` directory:

```bash
python -m app.auth create-admin
```

Enter the requested account details and a strong password.

To create a department account:

```bash
python -m app.auth create-department
```

Department accounts can also be created through the Administrator Dashboard.

### Step 5: Start the Backend

```bash
python -m uvicorn main:app --host 127.0.0.1 --port 8001 --reload
```

Backend:

http://127.0.0.1:8001

API documentation:

http://127.0.0.1:8001/docs

### Step 6: Set Up the Frontend

Open another terminal:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Start the frontend:

```bash
npm run dev
```

Open:

http://127.0.0.1:5173

---

## Application Navigation

The application provides six main sections:

| Section | Description |
|---------|-------------|
| Admin Dashboard | System administration and management |
| Citizen Login | Citizen registration and authentication |
| Department | Authorized road safety staff operations |
| Track Reports | Complaint status tracking |
| Submit Report | Road image and GPS complaint submission |
| Public Complaints | Public reports, comments, and replies |

---

## REST API Overview

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/register` | Register a citizen |
| POST | `/api/auth/login` | Sign in |
| GET | `/api/auth/me` | View authenticated account |
| POST | `/api/auth/logout` | Sign out |
| POST | `/api/reports` | Submit road complaint |
| GET | `/api/reports/{tracking_id}` | Track complaint |
| GET | `/api/complaints` | List public complaints |
| GET | `/api/reports/{tracking_id}/comments` | View approved comments |
| POST | `/api/reports/{tracking_id}/comments` | Submit citizen comment |
| GET | `/api/admin/reports` | View reports as staff |
| POST | `/api/admin/reports/{tracking_id}/detect` | Run DACT-Net prediction |
| POST | `/api/admin/reports/{tracking_id}/severity` | Assess severity |
| PATCH | `/api/admin/reports/{tracking_id}/severity/verify` | Verify severity |
| PATCH | `/api/admin/reports/{tracking_id}/status` | Update repair status |
| POST | `/api/admin/reports/{tracking_id}/reply` | Publish official reply |
| POST | `/api/auth/staff` | Create authorized staff account |

Protected endpoints require a valid Bearer token and the appropriate user role.

---

## Research Evaluation

The DACT-Net research is evaluated using the following metrics:

- Accuracy
- Precision
- Recall
- Macro-F1 Score
- Confusion Matrix
- Number of Model Parameters
- Computational Complexity (FLOPs)
- Inference Latency

### Planned Model Comparisons

| Model | Macro-F1 | Parameters | FLOPs | Latency |
|-------|----------|------------|-------|---------|
| ResNet50 | Pending | Pending | Pending | Pending |
| Vision Transformer | Pending | Pending | Pending | Pending |
| Hybrid CNN + ViT | Pending | Pending | Pending | Pending |
| DACT-Net without Token Selection | Pending | Pending | Pending | Pending |
| DACT-Net without JS Loss | Pending | Pending | Pending | Pending |
| Complete DACT-Net | Pending | Pending | Pending | Pending |

Experimental results will be documented after reproducible evaluation using verified train, validation, and test splits.

No unverified accuracy or performance claims are reported here.

---

## Future Enhancements

Potential improvements include:

- Damage segmentation and localization
- Automatic estimation of damaged surface area
- Calibrated, validated severity prediction
- Interactive map visualization of complaints
- Department assignment and escalation workflows
- Repair completion evidence
- Duplicate complaint identification
- Mobile application development
- Real-time notifications
- Evaluation across multiple geographical datasets
- Model optimization for edge devices

---

## Security and Privacy

The platform uses:

- Password hashing
- Session-based authentication
- Role-based access control
- Restricted AI detection endpoints
- GPS consent
- Administrator-controlled comment moderation

For production deployment, additional security measures such as HTTPS, rate limiting, secure hosting, backups, and privacy controls are required.

Do not publish user accounts, live complaint records, private GPS coordinates, environment secrets, or other personal information.

---

## Research Integrity

This project is an independent research and software implementation inspired by the cited base paper.

DACT-Net results should be evaluated using:

- Verified datasets
- Duplicate-safe data splits
- Reproducible training configurations
- Independent test evaluation
- Appropriate baseline comparisons
- Clearly documented limitations

Model performance and publication claims must be supported by actual experimental results.

---

## Project Status

**Research and Development**

The application architecture and model integration are under development and evaluation.

Feature availability and model performance should be verified against the current repository version before deployment.

---

## Reference

*Hybrid Vision Transformer and Convolutional Network for Automated Road Damage Detection.*

IET Image Processing, 2026.

DOI: https://doi.org/10.1049/ipr2.70330

---

## License

No open-source license has been specified yet.

Until a license is added, standard copyright restrictions apply. The repository being publicly visible does not automatically grant permission to reuse, modify, or redistribute its contents.

---

## Acknowledgment

This project is developed for academic research in Artificial Intelligence, Deep Learning, Computer Vision, and intelligent road infrastructure management.

**ROAD VISION AI — Intelligent Road Monitoring Through AI and Citizen Participation.**
