const http = require('http');
const fs = require('fs');
const path = require('path');
const { createProxy } = require('http-proxy');

const proxy = createProxy({});

const server = http.createServer((req, res) => {
  // 如果请求是API请求，转发到后端
  if (req.url.startsWith('/api')) {
    proxy.web(req, res, {
      target: 'http://localhost:8000',
      changeOrigin: true,
    });
    return;
  }

  // 如果请求是uploads，转发到后端
  if (req.url.startsWith('/uploads')) {
    proxy.web(req, res, {
      target: 'http://localhost:8000',
      changeOrigin: true,
    });
    return;
  }

  // 否则提供静态文件
  let filePath = '.' + req.url;
  if (filePath === './') {
    filePath = './dist/index.html';
  } else {
    filePath = './dist' + req.url;
  }

  const extname = path.extname(filePath);
  let contentType = 'text/html';
  
  switch (extname) {
    case '.js':
      contentType = 'text/javascript';
      break;
    case '.css':
      contentType = 'text/css';
      break;
    case '.json':
      contentType = 'application/json';
      break;
    case '.png':
      contentType = 'image/png';
      break;
    case '.jpg':
      contentType = 'image/jpeg';
      break;
    case '.svg':
      contentType = 'image/svg+xml';
      break;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      if (error.code === 'ENOENT') {
        fs.readFile('./dist/index.html', (err, content) => {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(content, 'utf-8');
        });
      } else {
        res.writeHead(500);
        res.end('Sorry, check with the site admin for error: ' + error.code + ' ..\n');
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content, 'utf-8');
    }
  });
});

const PORT = 3001;
server.listen(PORT, () => {
  console.log('Server running on http://localhost:' + PORT + '/');
});