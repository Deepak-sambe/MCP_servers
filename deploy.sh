#!/bin/bash

# Azure custom deployment script

echo "Starting deployment..."

# Navigate to deployment directory
cd "$DEPLOYMENT_SOURCE"

# Install dependencies
echo "Installing npm packages..."
npm install --production

# Copy files to destination
echo "Copying files..."
cp -r . "$DEPLOYMENT_TARGET"

echo "Deployment completed successfully!"