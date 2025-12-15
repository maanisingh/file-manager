const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { v4: uuidv4 } = require('uuid');
const cors = require('cors');

const app = express();
const PORT = 3847;

// Initialize database
const dataDir = './data';
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}
const db = new Database('./data/files.db');
db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    project_id TEXT,
    comment TEXT,
    size INTEGER,
    mime_type TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id)
  );
`);

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit
});

// API Routes

// Get all projects
app.get('/api/projects', (req, res) => {
  const projects = db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all();
  res.json(projects);
});

// Create project
app.post('/api/projects', (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Project name required' });

  const id = uuidv4();
  db.prepare('INSERT INTO projects (id, name) VALUES (?, ?)').run(id, name);
  res.json({ id, name, created_at: new Date().toISOString() });
});

// Delete project
app.delete('/api/projects/:id', (req, res) => {
  const { id } = req.params;

  // Get all files in this project and delete them
  const files = db.prepare('SELECT * FROM files WHERE project_id = ?').all(id);
  files.forEach(file => {
    const filePath = path.join(__dirname, 'uploads', file.filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  });

  db.prepare('DELETE FROM files WHERE project_id = ?').run(id);
  db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  res.json({ success: true });
});

// Get all files (optionally filtered by project)
app.get('/api/files', (req, res) => {
  const { project_id } = req.query;
  let query = `
    SELECT f.*, p.name as project_name
    FROM files f
    LEFT JOIN projects p ON f.project_id = p.id
  `;

  if (project_id) {
    query += ' WHERE f.project_id = ?';
    const files = db.prepare(query + ' ORDER BY f.created_at DESC').all(project_id);
    return res.json(files);
  }

  const files = db.prepare(query + ' ORDER BY f.created_at DESC').all();
  res.json(files);
});

// Upload file
app.post('/api/files', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const { project_id, comment } = req.body;
  const id = uuidv4();

  db.prepare(`
    INSERT INTO files (id, filename, original_name, project_id, comment, size, mime_type)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.file.filename, req.file.originalname, project_id || null, comment || null, req.file.size, req.file.mimetype);

  const file = db.prepare('SELECT f.*, p.name as project_name FROM files f LEFT JOIN projects p ON f.project_id = p.id WHERE f.id = ?').get(id);
  res.json(file);
});

// Update file (project assignment, comment)
app.patch('/api/files/:id', (req, res) => {
  const { id } = req.params;
  const { project_id, comment } = req.body;

  db.prepare('UPDATE files SET project_id = ?, comment = ? WHERE id = ?').run(project_id || null, comment || null, id);
  const file = db.prepare('SELECT f.*, p.name as project_name FROM files f LEFT JOIN projects p ON f.project_id = p.id WHERE f.id = ?').get(id);
  res.json(file);
});

// Delete file
app.delete('/api/files/:id', (req, res) => {
  const { id } = req.params;
  const file = db.prepare('SELECT * FROM files WHERE id = ?').get(id);

  if (file) {
    const filePath = path.join(__dirname, 'uploads', file.filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    db.prepare('DELETE FROM files WHERE id = ?').run(id);
  }

  res.json({ success: true });
});

// Get single file by ID
app.get('/api/files/:id', (req, res) => {
  const { id } = req.params;
  const file = db.prepare('SELECT f.*, p.name as project_name FROM files f LEFT JOIN projects p ON f.project_id = p.id WHERE f.id = ?').get(id);
  if (!file) return res.status(404).json({ error: 'File not found' });
  res.json(file);
});

// Get single project by ID
app.get('/api/projects/:id', (req, res) => {
  const { id } = req.params;
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const files = db.prepare('SELECT * FROM files WHERE project_id = ? ORDER BY created_at DESC').all(id);
  res.json({ ...project, files });
});

// Serve main page and handle client-side routes
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/file/:id', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/project/:id', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`File Manager running on port ${PORT}`);
});
